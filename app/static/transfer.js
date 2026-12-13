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

  async function fetchAccounts(q, limit, opts) {
    opts = opts || {};
    var url = '/api/accounts?limit=' + limit + '&offset=0&cache=' + (opts.cache !== false);
    if (q) url += '&q=' + encodeURIComponent(q);
    var res = await fetch(url, { signal: opts.signal });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.detail || ('Lỗi HTTP ' + res.status));
    return (data.rows || []).map(toAccount);
  }

  async function resolveAccount(id) {
    if (!UUID_RE.test(id)) return null;
    var rows = await fetchAccounts(id, 5, { cache: false });
    var key = id.toLowerCase();
    return rows.filter(function (a) { return a.id.toLowerCase() === key; })[0] || null;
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

  function openPicker(role) {
    picker.role = role;
    $('#pickerTitle').textContent = role === 'src' ? 'Chọn tài khoản nguồn' : 'Chọn người nhận';
    $('#pickerQ').value = '';
    var d = $('#picker');
    if (!d.open) d.showModal();
    $('#pickerQ').focus();
    runPickerSearch('');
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

  function runPickerSearch(q) {
    var body = $('#pickerBody');
    var role = picker.role;
    if (picker.ctrl) picker.ctrl.abort();
    picker.ctrl = new AbortController();
    var ctrl = picker.ctrl;
    body.innerHTML = skeleton();

    fetchAccounts(q, 8, { signal: ctrl.signal }).then(function (rows) {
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
      body.innerHTML = '<p class="picker-empty">Không tải được danh sách: ' + esc(err.message) + '</p>';
    });
  }

  async function choose(id) {
    var role = picker.role;
    var acc = picker.rows && picker.rows[id];
    if (!acc) return;
    // Làm mới số dư/ thông tin mới nhất trước khi dùng (tránh dữ liệu cache cũ)
    try {
      var fresh = await resolveAccount(id);
      if (fresh) acc = fresh;
    } catch (e) { /* dùng dữ liệu đã có */ }
    if (role === 'src') { state.src = acc; state.touched.src = true; renderSrc(); }
    else { state.dst = acc; state.touched.dst = true; renderDst(); }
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
    [['src', '#srcMsg', '#srcBtn'], ['dst', '#dstMsg', '#dstBtn'], ['amt', '#amtMsg', '#amountBox']].forEach(function (k) {
      var show = t[k[0]] && m[k[0]];
      $(k[1]).textContent = show ? m[k[0]] : '';
      $(k[2]).classList.toggle('invalid', !!show);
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
    var first = m.src ? '#srcBtn' : m.dst ? '#dstBtn' : m.amt ? '#amount' : null;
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
      var res = await fetch(url, { method: 'POST', signal: ctrl.signal });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) showFail(failMessage(res.status, data), false);
      else await showSuccess(snapshot, data, started);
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

  async function showSuccess(s, data, started) {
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
      row('Thời gian xử lý', esc(data.ms) + ' ms' + (data.retries ? ' · thử lại ' + esc(data.retries) + ' lần' : ''));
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

    $('#resultActions').className = 'btn-split even';
    $('#resultActions').innerHTML =
      '<button type="button" class="secondary btn-lg" id="rcCopy">Sao chép biên lai</button>' +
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
      var res = await fetch('/api/sample_ids?n=2');
      var data = await res.json();
      if (!data.ids || data.ids.length < 2) throw new Error('empty');
      var pair = await Promise.all([resolveAccount(data.ids[0]), resolveAccount(data.ids[1])]);
      if (pair[0]) { state.src = pair[0]; renderSrc(); }
      if (pair[1]) { state.dst = pair[1]; renderDst(); }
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
    $('#pickerClose').addEventListener('click', closePicker);
    $('#picker').addEventListener('click', function (e) { if (e.target === this) closePicker(); });
    $('#pickerQ').addEventListener('input', function (e) {
      clearTimeout(picker.timer);
      var q = e.target.value.trim();
      picker.timer = setTimeout(function () { runPickerSearch(q); }, 280);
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
    $('#labBalance').addEventListener('click', function () {
      var v = $('#id').value.trim();
      if (!v) { $('#out').className = 'error'; $('#out').textContent = 'Nhập mã tài khoản.'; return; }
      apiFetch('/api/account/' + encodeURIComponent(v) + '?cache=' + $('#cache').checked).catch(function () {});
    });
    $('#labSample').addEventListener('click', function () {
      apiFetch('/api/sample_ids?n=3').then(fillSampleIds).catch(function () {});
    });
    $('#labStats').addEventListener('click', function () { apiFetch('/api/stats/branch').catch(function () {}); });
    $('#labExplain').addEventListener('click', function () {
      apiFetch('/api/explain?q=' + encodeURIComponent('SELECT branch_id,count(*) FROM accounts GROUP BY branch_id')).catch(function () {});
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
      if (id) { var a = await resolveAccount(id); if (a) { state.src = a; renderSrc(); } }
      if (to) { var b = await resolveAccount(to); if (b) { state.dst = b; renderDst(); } }
      paint();
    } catch (e) { /* bỏ qua, người dùng tự chọn */ }
  }

  init();
})();
