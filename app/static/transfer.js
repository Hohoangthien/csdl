/* Luồng chuyển tiền: nhập thông tin → xác nhận → kết quả */
(function () {
  'use strict';

  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var FEE = 0;
  var RECENT_KEY = 'banklab.recents';
  var NBSP = '\u00a0';

  var $ = function (s) { return document.querySelector(s); };
  var nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

  var state = {
    step: 1,
    src: null,
    dst: null,
    amount: 0,
    touched: {},
    submitting: false,
    attempt: null
  };

  /* ---------- Tiện ích ---------- */
  function money(n) { return nf.format(n) + NBSP + '₫'; }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function shortId(id) { return id.slice(0, 8) + '…' + id.slice(-4); }

  function initials(name) {
    var w = String(name || '?').trim().split(/\s+/);
    var s = w.length > 1 ? w[0][0] + w[w.length - 1][0] : (w[0] || '?').slice(0, 2);
    return s.toUpperCase();
  }

  function hue(id) {
    var h = 0;
    for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
    return h;
  }

  function avatar(acc) {
    return '<span class="avatar" style="--h:' + hue(acc.id) + '" aria-hidden="true">' + esc(initials(acc.name)) + '</span>';
  }

  var toastTimer;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  /* Đọc số tiền bằng chữ (tiếng Việt) */
  var DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  var UNITS = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];

  function readTriple(t, hasHigher) {
    var h = Math.floor(t / 100), r = t % 100, d = Math.floor(r / 10), u = r % 10, p = [];
    if (h > 0 || (hasHigher && t > 0)) p.push(DIGITS[h] + ' trăm');
    if (d > 1) {
      p.push(DIGITS[d] + ' mươi');
      if (u === 1) p.push('mốt'); else if (u === 5) p.push('lăm'); else if (u > 0) p.push(DIGITS[u]);
    } else if (d === 1) {
      p.push('mười');
      if (u === 5) p.push('lăm'); else if (u > 0) p.push(DIGITS[u]);
    } else if (u > 0) {
      if (h > 0 || hasHigher) p.push('lẻ');
      p.push(DIGITS[u]);
    }
    return p.join(' ');
  }

  function amountWords(n) {
    if (!n) return '';
    var groups = [];
    var x = n;
    while (x > 0) { groups.push(x % 1000); x = Math.floor(x / 1000); }
    var out = [], seen = false;
    for (var i = groups.length - 1; i >= 0; i--) {
      if (groups[i] === 0) continue;
      out.push(readTriple(groups[i], seen) + (UNITS[i] ? ' ' + UNITS[i] : ''));
      seen = true;
    }
    var s = out.join(' ') + ' đồng';
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  /* ---------- API ---------- */
  function toAccount(r) {
    return { id: r.id, name: r.full_name, balance: Number(r.balance), branch: r.branch_id };
  }

  function cacheFlag(opts) {
    opts = opts || {};
    if (opts.cache === true || opts.cache === false) return opts.cache;
    return window.BankPerf ? BankPerf.useRedisCache() : true;
  }

  async function fetchAccounts(q, limit, opts) {
    opts = opts || {};
    var useCache = cacheFlag(opts);
    var url = '/api/accounts?limit=' + limit + '&offset=0&cache=' + useCache;
    if (q) url += '&q=' + encodeURIComponent(q);
    var label = q ? 'Tìm tài khoản (picker)' : 'Danh sách tài khoản (picker)';
    if (window.BankPerf) {
      var wrapped = await BankPerf.fetchJson(label, url, { signal: opts.signal });
      if (!wrapped.res.ok) throw new Error(wrapped.data.detail || ('Lỗi HTTP ' + wrapped.res.status));
      return {
        rows: (wrapped.data.rows || []).map(toAccount),
        meta: {
          clientMs: wrapped.clientMs,
          serverMs: wrapped.data.ms,
          source: wrapped.data.source,
          cache_status: wrapped.data.cache_status,
        },
      };
    }
    var res = await fetch(url, { signal: opts.signal });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.detail || ('Lỗi HTTP ' + res.status));
    return { rows: (data.rows || []).map(toAccount), meta: {} };
  }

  async function resolveAccount(id, opts) {
    if (!UUID_RE.test(id)) return null;
    opts = opts || {};
    var useCache = cacheFlag(opts);
    var url = '/api/account/' + encodeURIComponent(id) + '?cache=' + useCache;
    var label = 'Tra số dư tài khoản';
    if (window.BankPerf) {
      var wrapped = await BankPerf.fetchJson(label, url, { signal: opts.signal });
      if (!wrapped.res.ok) return null;
      var d = wrapped.data.data || wrapped.data;
      if (!d || !d.id) return null;
      return {
        id: d.id,
        name: d.full_name || d.name || (opts.fallbackName || '—'),
        balance: Number(d.balance),
        branch: d.branch_id,
      };
    }
    var res = await fetch(url, { signal: opts.signal });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) return null;
    var row = data.data || data;
    if (!row || !row.id) return null;
    return { id: row.id, name: row.full_name || row.name, balance: Number(row.balance), branch: row.branch_id };
  }

  /* ---------- Gần đây ---------- */
  function loadRecents() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch (e) { return []; }
  }
  function saveRecent(acc) {
    var list = loadRecents().filter(function (r) { return r.id !== acc.id; });
    list.unshift({ id: acc.id, name: acc.name, branch: acc.branch });
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 5))); } catch (e) { /* bỏ qua */ }
  }

  /* ---------- Hiển thị tài khoản đã chọn ---------- */
  function renderSrc() {
    var b = $('#srcBtn'), a = state.src;
    b.classList.toggle('filled', !!a);
    b.classList.toggle('src', !!a);
    if (!a) {
      b.innerHTML = '<span class="plus" aria-hidden="true">+</span><span class="txt"><strong>Chọn tài khoản nguồn</strong><small>Tìm theo tên hoặc mã tài khoản</small></span><span class="chev" aria-hidden="true">›</span>';
      return;
    }
    b.innerHTML =
      '<span class="top"><span>Tài khoản nguồn</span><span>Thay đổi ›</span></span>' +
      '<span class="name">' + esc(a.name) + '</span>' +
      '<span class="num">' + esc(shortId(a.id)) + ' · Chi nhánh ' + esc(a.branch) + '</span>' +
      '<span class="bal-label">Số dư khả dụng</span>' +
      '<span class="bal">' + money(a.balance) + '</span>';
  }

  function renderDst() {
    var b = $('#dstBtn'), a = state.dst;
    b.classList.toggle('filled', !!a);
    if (!a) {
      b.innerHTML = '<span class="plus" aria-hidden="true">+</span><span class="txt"><strong>Chọn người nhận</strong><small>Tìm theo tên hoặc mã tài khoản</small></span><span class="chev" aria-hidden="true">›</span>';
      return;
    }
    b.innerHTML = avatar(a) +
      '<span class="txt"><strong>' + esc(a.name) + '</strong><small class="mono">' + esc(shortId(a.id)) + ' · Chi nhánh ' + esc(a.branch) + '</small></span>' +
      '<span class="chev">Thay đổi ›</span>';
  }

  /* ---------- Chọn tài khoản (dialog) ---------- */
  var picker = { role: null, timer: null, ctrl: null };

  function openPicker(role, initialQ) {
    picker.role = role;
    $('#pickerTitle').textContent = role === 'src' ? 'Chọn tài khoản nguồn' : 'Chọn người nhận';
    var q = initialQ == null ? '' : String(initialQ);
    $('#pickerQ').value = q;
    var d = $('#picker');
    if (!d.open) d.showModal();
    $('#pickerQ').focus();
    runPickerSearch(q);
  }

  function assignAccount(role, acc) {
    if (role === 'src') {
      state.src = acc;
      state.touched.src = true;
      renderSrc();
    } else {
      state.dst = acc;
      state.touched.dst = true;
      renderDst();
    }
    syncQuickFromState(role);
    paint();
  }

  function syncQuickFromState(role) {
    var input = role === 'src' ? $('#srcQuick') : $('#dstQuick');
    var acc = role === 'src' ? state.src : state.dst;
    if (input && document.activeElement !== input) {
      input.value = acc ? acc.name : '';
    }
  }

  async function applyQuickSearch(role) {
    var input = role === 'src' ? $('#srcQuick') : $('#dstQuick');
    var q = input.value.trim();
    if (!q) {
      toast('Nhập tên hoặc mã tài khoản');
      input.focus();
      return;
    }
    var other = role === 'src' ? state.dst : state.src;
    var btn = role === 'src' ? $('#srcQuickGo') : $('#dstQuickGo');
    btn.disabled = true;
    try {
      if (UUID_RE.test(q)) {
        var fresh = await resolveAccount(q);
        if (!fresh) {
          toast('Không tìm thấy tài khoản với mã này');
          return;
        }
        if (other && other.id === fresh.id) {
          toast(role === 'src' ? 'Trùng với tài khoản nhận' : 'Trùng với tài khoản nguồn');
          return;
        }
        assignAccount(role, fresh);
        toast('Đã chọn ' + fresh.name);
        return;
      }
      var result = await fetchAccounts(q, 8);
      var rows = result.rows.filter(function (a) { return !other || other.id !== a.id; });
      if (!rows.length) {
        toast('Không tìm thấy tài khoản phù hợp');
        return;
      }
      if (rows.length === 1) {
        var pick = rows[0];
        if (role === 'src') {
          var again = await resolveAccount(pick.id, { fallbackName: pick.name });
          if (again) pick = again;
        }
        assignAccount(role, pick);
        toast('Đã chọn ' + pick.name);
        return;
      }
      toast('Có ' + rows.length + ' kết quả — chọn trong danh sách');
      openPicker(role, q);
    } catch (err) {
      toast('Lỗi tìm kiếm: ' + (err.message || err));
    } finally {
      btn.disabled = false;
    }
  }

  function closePicker() {
    var d = $('#picker');
    if (d.open) d.close();
    if (picker.ctrl) picker.ctrl.abort();
  }

  function skeleton() {
    var s = '';
    for (var i = 0; i < 4; i++) s += '<div class="skel"><i></i><b></b></div>';
    return s;
  }

  function pickRow(a, role, disabledReason) {
    var other = role === 'src' ? state.dst : state.src;
    var dis = (other && other.id === a.id) ? disabledReason : '';
    var side = role === 'src'
      ? '<span class="side">' + money(a.balance) + '<small>Khả dụng</small></span>'
      : '';
    return '<button type="button" class="pick" data-id="' + esc(a.id) + '"' + (dis ? ' disabled' : '') + '>' +
      avatar(a) +
      '<span class="meta"><strong>' + esc(a.name) + '</strong><small>' + esc(shortId(a.id)) + ' · CN ' + esc(a.branch) + (dis ? ' · ' + esc(dis) : '') + '</small></span>' +
      side + '</button>';
  }

  function setPickerPerf(meta) {
    var el = $('#pickerPerf');
    if (!el) return;
    if (!meta || meta.clientMs == null) { el.textContent = ''; return; }
    el.textContent = window.BankPerf
      ? BankPerf.perfSummary({ ms: meta.serverMs, source: meta.source, cache_status: meta.cache_status }, meta.clientMs)
      : '';
  }

  function runPickerSearch(q) {
    var body = $('#pickerBody');
    var role = picker.role;
    if (picker.ctrl) picker.ctrl.abort();
    picker.ctrl = new AbortController();
    var ctrl = picker.ctrl;
    body.innerHTML = skeleton();
    setPickerPerf(null);

    fetchAccounts(q, 8, { signal: ctrl.signal }).then(function (result) {
      var rows = result.rows;
      setPickerPerf(result.meta);
      picker.rows = {};
      var html = '';
      var disabledReason = role === 'src' ? 'Đang là người nhận' : 'Đang là tài khoản nguồn';

      if (!q && role === 'dst') {
        var rec = loadRecents().filter(function (r) { return !state.src || r.id !== state.src.id; });
        if (rec.length) {
          html += '<div class="picker-group-title">Gần đây</div>';
          rec.forEach(function (r) {
            picker.rows[r.id] = r;
            html += pickRow({ id: r.id, name: r.name, branch: r.branch, balance: 0 }, role, disabledReason);
          });
        }
      }
      if (rows.length) {
        html += '<div class="picker-group-title">' + (q ? 'Kết quả tìm kiếm' : 'Gợi ý') + '</div>';
        rows.forEach(function (a) {
          picker.rows[a.id] = a;
          html += pickRow(a, role, disabledReason);
        });
      } else {
        html += '<p class="picker-empty">Không tìm thấy tài khoản phù hợp' + (q ? ' với “' + esc(q) + '”' : '') + '.</p>';
      }
      body.innerHTML = html;
    }).catch(function (err) {
      if (err.name === 'AbortError') return;
      setPickerPerf(null);
      body.innerHTML = '<p class="picker-empty">Không tải được danh sách: ' + esc(err.message) + '</p>';
    });
  }

  async function choose(id) {
    var role = picker.role;
    var acc = picker.rows && picker.rows[id];
    if (!acc) return;
    // Làm mới số dư/ thông tin mới nhất trước khi dùng (tránh dữ liệu cache cũ)
    try {
      var fresh = await resolveAccount(id, { fallbackName: acc.name });
      if (fresh) acc = fresh;
    } catch (e) { /* dùng dữ liệu đã có */ }
    if (role === 'src') { state.src = acc; state.touched.src = true; renderSrc(); syncQuickFromState('src'); }
    else { state.dst = acc; state.touched.dst = true; renderDst(); syncQuickFromState('dst'); }
    closePicker();
    paint();
    var next = role === 'src' ? (state.dst ? '#amount' : '#dstBtn') : '#amount';
    $(next).focus();
  }

  /* ---------- Số tiền ---------- */
  function onAmountInput(e) {
    var el = e.target;
    var digitsBefore = el.value.slice(0, el.selectionStart).replace(/\D/g, '').length;
    var raw = el.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 12);
    state.amount = raw ? parseInt(raw, 10) : 0;
    el.value = raw ? nf.format(state.amount) : '';
    // giữ vị trí con trỏ theo số chữ số đứng trước
    var pos = 0, seen = 0;
    while (pos < el.value.length && seen < digitsBefore) { if (/\d/.test(el.value[pos])) seen++; pos++; }
    el.setSelectionRange(pos, pos);
    state.touched.amt = true;
    paint();
  }

  function setAmount(n) {
    state.amount = n;
    $('#amount').value = n ? nf.format(n) : '';
    state.touched.amt = true;
    paint();
  }

  /* ---------- Kiểm tra hợp lệ & vẽ lỗi ---------- */
  function errors() {
    var m = {};
    if (!state.src) m.src = 'Vui lòng chọn tài khoản nguồn.';
    if (!state.dst) m.dst = 'Vui lòng chọn người nhận.';
    else if (state.src && state.src.id === state.dst.id) m.dst = 'Tài khoản nhận phải khác tài khoản nguồn.';
    if (!state.amount) m.amt = 'Vui lòng nhập số tiền cần chuyển.';
    else if (state.src && state.amount + FEE > state.src.balance) {
      m.amt = 'Số dư khả dụng không đủ (còn ' + money(state.src.balance) + ').';
    }
    return m;
  }

  function paint() {
    var m = errors();
    var t = state.touched;
    [['src', '#srcMsg', '#srcBtn', '#srcQuickBox'], ['dst', '#dstMsg', '#dstBtn', '#dstQuickBox'], ['amt', '#amtMsg', '#amountBox']].forEach(function (k) {
      var show = t[k[0]] && m[k[0]];
      $(k[1]).textContent = show ? m[k[0]] : '';
      $(k[2]).classList.toggle('invalid', !!show);
      if (k[3]) $(k[3]).classList.toggle('invalid', !!show);
    });
    $('#amountWords').textContent = amountWords(state.amount);
    Array.prototype.forEach.call(document.querySelectorAll('.chip'), function (c) {
      c.classList.toggle('on', Number(c.dataset.amt) === state.amount);
    });
    return m;
  }

  /* ---------- Điều hướng bước ---------- */
  function go(step) {
    state.step = step;
    [1, 2, 3].forEach(function (n) { $('#step' + n).hidden = n !== step; });
    Array.prototype.forEach.call(document.querySelectorAll('#stepper li'), function (li) {
      var n = Number(li.dataset.step);
      li.classList.toggle('is-current', n === step);
      li.classList.toggle('is-done', n < step);
      li.classList.remove('is-fail');
      if (n === step) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
      li.querySelector('.dot').textContent = n < step ? '✓' : n;
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    var h = $('#t' + step);
    if (h) h.focus({ preventScroll: true });
  }

  function toConfirm() {
    state.touched = { src: true, dst: true, amt: true };
    var m = paint();
    var first = m.src ? '#srcQuick' : m.dst ? '#dstQuick' : m.amt ? '#amount' : null;
    if (first) { $(first).focus(); return; }

    $('#cfAmount').textContent = money(state.amount);
    $('#cfWords').textContent = amountWords(state.amount);
    $('#cfSrc').innerHTML = esc(state.src.name) + '<small>' + esc(shortId(state.src.id)) + '</small>';
    $('#cfDst').innerHTML = esc(state.dst.name) + '<small>' + esc(shortId(state.dst.id)) + '</small>';
    $('#cfTotal').textContent = money(state.amount + FEE);
    $('#cfAfter').textContent = money(state.src.balance - state.amount - FEE);
    go(2);
  }

  /* ---------- Gửi giao dịch ---------- */
  function setBusy(b) {
    var btn = $('#cfSubmit');
    btn.classList.toggle('is-busy', b);
    btn.disabled = b;
    $('#cfBack').disabled = b;
    btn.querySelector('.lbl').textContent = b ? 'Đang xử lý…' : 'Xác nhận chuyển';
  }

  function failMessage(status, data) {
    var d = String(data && (data.detail || data.error) || '');
    if (/so du khong du/i.test(d)) return 'Số dư tài khoản nguồn không đủ để thực hiện giao dịch.';
    if (status === 503) return 'Hệ thống đang xử lý quá nhiều giao dịch cùng lúc. Giao dịch chưa được thực hiện, vui lòng thử lại sau ít phút.';
    if (status === 422 || status === 400) return 'Thông tin giao dịch không hợp lệ. Vui lòng kiểm tra lại.';
    return 'Hệ thống gặp sự cố khi xử lý giao dịch. Vui lòng kiểm tra số dư trước khi thử lại.';
  }

  async function submit() {
    if (state.submitting) return;
    state.submitting = true;
    setBusy(true);
    var snapshot = { src: state.src, dst: state.dst, amount: state.amount };
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 20000);
    var started = new Date();
    try {
      var url = '/api/transfer?src=' + encodeURIComponent(snapshot.src.id) +
        '&dst=' + encodeURIComponent(snapshot.dst.id) +
        '&amount=' + encodeURIComponent(snapshot.amount);
      var t0 = performance.now();
      var res = await fetch(url, { method: 'POST', signal: ctrl.signal });
      var clientMs = performance.now() - t0;
      var data = await res.json().catch(function () { return {}; });
      if (window.BankPerf) {
        BankPerf.log('Chuyển tiền (POST)', {
          clientMs: clientMs,
          serverMs: data.ms,
          source: data.source,
          ok: res.ok,
          extra: res.ok ? '' : failMessage(res.status, data),
        });
      }
      if (!res.ok) showFail(failMessage(res.status, data), false);
      else await showSuccess(snapshot, data, started, clientMs);
    } catch (err) {
      showFail('Không nhận được phản hồi từ hệ thống nên chưa rõ giao dịch đã được thực hiện hay chưa. Hãy kiểm tra số dư trước khi chuyển lại để tránh trùng giao dịch.', true);
    } finally {
      clearTimeout(timer);
      state.submitting = false;
      setBusy(false);
    }
  }

  var ICON_OK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  var ICON_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  var ICON_Q = '<svg viewBox="0 0 24 24"><path d="M12 7v6M12 17.5v.01"/></svg>';

  function row(k, v) { return '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>'; }
  function acctCell(a) { return esc(a.name) + '<small>' + esc(shortId(a.id)) + '</small>'; }

  function fmtTime(d) {
    return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function setResultHeader(kind, title, sub) {
    var icon = $('#resultIcon');
    icon.className = 'result-icon ' + kind;
    icon.innerHTML = kind === 'ok' ? ICON_OK : kind === 'fail' ? ICON_X : ICON_Q;
    $('#t3').textContent = title;
    $('#resultSub').textContent = sub;
  }

  async function showSuccess(s, data, started, clientMs) {
    saveRecent(s.dst);
    var now = new Date();
    var newBalance = s.src.balance - s.amount - FEE;
    try {
      var fresh = await resolveAccount(s.src.id);
      if (fresh) newBalance = fresh.balance;
    } catch (e) { /* dùng số dư ước tính */ }
    state.src = Object.assign({}, s.src, { balance: newBalance });

    go(3);
    setResultHeader('ok', 'Chuyển tiền thành công', 'Giao dịch đã được ghi nhận vào cụm cơ sở dữ liệu.');
    var amt = $('#resultAmount');
    amt.className = 'result-amount ok';
    amt.textContent = money(s.amount);

    var html =
      row('Thời gian', esc(fmtTime(now))) +
      row('Từ tài khoản', acctCell(s.src)) +
      row('Đến tài khoản', acctCell(s.dst)) +
      row('Phí giao dịch', '<span class="free">Miễn phí</span>') +
      row('Số dư còn lại', money(newBalance)) +
      row('Thời gian xử lý', esc(data.ms) + ' ms (server)' +
        (clientMs != null ? ' · ' + (window.BankPerf ? BankPerf.roundMs(clientMs) : Math.round(clientMs)) + ' ms (client)' : '') +
        (data.retries ? ' · thử lại ' + esc(data.retries) + ' lần' : ''));
    $('#receipt').innerHTML = html;

    state.attempt = {
      text: [
        'BIÊN LAI CHUYỂN TIỀN — Bank Lab',
        'Thời gian: ' + fmtTime(now),
        'Từ: ' + s.src.name + ' (' + s.src.id + ')',
        'Đến: ' + s.dst.name + ' (' + s.dst.id + ')',
        'Số tiền: ' + money(s.amount),
        'Phí: Miễn phí',
        'Trạng thái: Thành công'
      ].join('\n')
    };

    var historyUrl = 'transactions.html?account=' + encodeURIComponent(s.src.id);
    if (data.transaction_id) {
      historyUrl += '&highlight=' + encodeURIComponent(data.transaction_id);
    } else {
      historyUrl += '&q=' + encodeURIComponent(s.src.name);
    }

    $('#resultActions').className = 'btn-split triple';
    $('#resultActions').innerHTML =
      '<button type="button" class="secondary btn-lg" id="rcCopy">Sao chép biên lai</button>' +
      '<a class="secondary btn-lg" id="rcHistory" href="' + esc(historyUrl) + '">Xem lịch sử GD</a>' +
      '<button type="button" class="primary btn-lg" id="rcNew">Giao dịch mới</button>';
    $('#rcNew').focus();
  }

  function showFail(message, unknown) {
    go(3);
    var li = $('#stepper li[data-step="3"]');
    li.classList.remove('is-current');
    li.classList.add('is-fail');
    li.querySelector('.dot').textContent = '!';
    setResultHeader(unknown ? 'warn' : 'fail', unknown ? 'Chưa xác định kết quả' : 'Giao dịch chưa thành công', message);
    $('#resultAmount').className = 'result-amount';
    $('#resultAmount').textContent = money(state.amount);
    $('#receipt').innerHTML =
      row('Từ tài khoản', acctCell(state.src)) +
      row('Đến tài khoản', acctCell(state.dst)) +
      row('Trạng thái', unknown ? '<span style="color:var(--warning)">Chưa xác định</span>' : '<span style="color:var(--danger)">Không thực hiện</span>');
    $('#resultActions').className = 'btn-split even';
    $('#resultActions').innerHTML = unknown
      ? '<button type="button" class="secondary btn-lg" id="rcEdit">Về màn hình nhập</button>' +
        '<button type="button" class="primary btn-lg" id="rcCheck">Kiểm tra số dư</button>'
      : '<button type="button" class="secondary btn-lg" id="rcEdit">Chỉnh sửa</button>' +
        '<button type="button" class="primary btn-lg" id="rcRetry">Thử lại</button>';
    $('#rcRetry, #rcCheck').focus();
  }

  async function checkBalance() {
    var btn = $('#rcCheck');
    var before = state.src.balance;
    btn.disabled = true;
    try {
      var fresh = await resolveAccount(state.src.id);
      if (fresh) {
        state.src = fresh;
        var moved = Math.round((before - fresh.balance) * 100) / 100;
        var msg = moved === state.amount
          ? 'Số dư đã giảm ' + money(state.amount) + ' — giao dịch có vẻ đã được thực hiện.'
          : moved === 0
            ? 'Số dư không đổi (' + money(fresh.balance) + ') — giao dịch chưa được thực hiện.'
            : 'Số dư hiện tại: ' + money(fresh.balance) + '.';
        $('#resultSub').textContent = msg;
      }
    } catch (e) {
      toast('Chưa kiểm tra được số dư, vui lòng thử lại');
    }
    btn.disabled = false;
  }

  function newTransfer() {
    state.dst = null;
    state.amount = 0;
    state.touched = {};
    $('#amount').value = '';
    if ($('#srcQuick')) $('#srcQuick').value = state.src ? state.src.name : '';
    if ($('#dstQuick')) $('#dstQuick').value = '';
    renderSrc();
    renderDst();
    paint();
    go(1);
    $('#dstBtn').focus();
  }

  /* ---------- Điền nhanh bằng tài khoản mẫu ---------- */
  async function useSamples() {
    var btn = $('#sampleBtn');
    btn.disabled = true;
    try {
      var data;
      if (window.BankPerf) {
        var r = await BankPerf.fetchJson('Lấy mã tài khoản mẫu', '/api/sample_ids?n=2');
        if (!r.res.ok) throw new Error('empty');
        data = r.data;
      } else {
        var res = await fetch('/api/sample_ids?n=2');
        data = await res.json();
      }
      if (!data.ids || data.ids.length < 2) throw new Error('empty');
      var pair = await Promise.all([resolveAccount(data.ids[0]), resolveAccount(data.ids[1])]);
      if (pair[0]) { state.src = pair[0]; renderSrc(); syncQuickFromState('src'); }
      if (pair[1]) { state.dst = pair[1]; renderDst(); syncQuickFromState('dst'); }
      state.touched = {};
      paint();
      $('#amount').focus();
    } catch (e) {
      toast('Không lấy được tài khoản mẫu');
    }
    btn.disabled = false;
  }

  /* ---------- Gắn sự kiện ---------- */
  function bind() {
    $('#srcBtn').addEventListener('click', function () { openPicker('src'); });
    $('#dstBtn').addEventListener('click', function () { openPicker('dst'); });
    $('#srcQuickGo').addEventListener('click', function () { applyQuickSearch('src'); });
    $('#dstQuickGo').addEventListener('click', function () { applyQuickSearch('dst'); });
    $('#srcQuick').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); applyQuickSearch('src'); }
    });
    $('#dstQuick').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); applyQuickSearch('dst'); }
    });
    $('#pickerClose').addEventListener('click', closePicker);
    $('#picker').addEventListener('click', function (e) { if (e.target === this) closePicker(); });
    $('#pickerQ').addEventListener('input', function (e) {
      clearTimeout(picker.timer);
      var q = e.target.value.trim();
      picker.timer = setTimeout(function () { runPickerSearch(q); }, 450);
    });
    $('#pickerBody').addEventListener('click', function (e) {
      var b = e.target.closest('button.pick');
      if (b && !b.disabled) choose(b.dataset.id);
    });

    $('#amount').addEventListener('input', onAmountInput);
    $('#amount').addEventListener('keydown', function (e) { if (e.key === 'Enter') toConfirm(); });
    Array.prototype.forEach.call(document.querySelectorAll('.chip'), function (c) {
      c.addEventListener('click', function () { setAmount(Number(c.dataset.amt)); });
    });

    $('#sampleBtn').addEventListener('click', useSamples);
    $('#toConfirm').addEventListener('click', toConfirm);
    $('#cfBack').addEventListener('click', function () { go(1); });
    $('#cfSubmit').addEventListener('click', submit);

    $('#resultActions').addEventListener('click', function (e) {
      var id = e.target.id;
      if (id === 'rcNew') newTransfer();
      else if (id === 'rcEdit') go(1);
      else if (id === 'rcRetry') go(2);
      else if (id === 'rcCheck') checkBalance();
      else if (id === 'rcCopy' && state.attempt) {
        (navigator.clipboard ? navigator.clipboard.writeText(state.attempt.text) : Promise.reject())
          .then(function () { toast('Đã sao chép biên lai'); })
          .catch(function () { toast('Không sao chép được'); });
      }
    });

    // Công cụ lab
    var labCache = $('#cache');
    if (labCache) {
      labCache.addEventListener('change', function () {
        var top = $('#useRedis');
        if (top) top.checked = labCache.checked;
      });
    }

    $('#labBalance').addEventListener('click', function () {
      var v = $('#id').value.trim();
      if (!v) { $('#out').className = 'error'; $('#out').textContent = 'Nhập mã tài khoản.'; return; }
      apiFetch('/api/account/' + encodeURIComponent(v) + '?cache=' + (window.BankPerf ? BankPerf.useRedisCache() : $('#cache').checked), {}, 'Tra số dư (lab)').catch(function () {});
    });
    $('#labSample').addEventListener('click', function () {
      apiFetch('/api/sample_ids?n=3', {}, 'Mã mẫu (lab)').then(fillSampleIds).catch(function () {});
    });
    $('#labStats').addEventListener('click', function () {
      apiFetch('/api/stats/branch', {}, 'Thống kê chi nhánh').catch(function () {});
    });
    $('#labExplain').addEventListener('click', function () {
      apiFetch('/api/explain?q=' + encodeURIComponent('SELECT branch_id,count(*) FROM accounts GROUP BY branch_id'), {}, 'EXPLAIN truy vấn').catch(function () {});
    });
  }

  async function init() {
    bind();
    renderSrc();
    renderDst();
    paint();

    var p = new URLSearchParams(location.search);
    var id = p.get('id') || p.get('src');
    var to = p.get('to');
    if (id) $('#id').value = id;
    try {
      if (id) {
        var a = await resolveAccount(id);
        if (a) { state.src = a; renderSrc(); syncQuickFromState('src'); }
      }
      if (to) {
        var b = await resolveAccount(to);
        if (b) { state.dst = b; renderDst(); syncQuickFromState('dst'); }
      }
      paint();
    } catch (e) { /* bỏ qua, người dùng tự chọn */ }
  }

  init();
})();
