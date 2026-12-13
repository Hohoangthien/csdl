function setActiveNav() {
  var path = location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('nav.tabs a').forEach(function (a) {
    var href = a.getAttribute('href');
    a.classList.toggle('active', href === path || (path === '' && href === 'index.html'));
  });
}

async function apiFetch(url, options) {
  var out = document.getElementById('out');
  if (out) {
    out.className = 'loading';
    out.textContent = 'Dang goi ' + url + '…';
  }
  try {
    var res = await fetch(url, options);
    var data = await res.json().catch(function () {
      return { error: 'Phan hoi khong phai JSON', status: res.status };
    });
    if (!res.ok) {
      throw new Error(data.detail || data.error || res.statusText || 'Loi HTTP ' + res.status);
    }
    if (out) {
      out.className = '';
      out.textContent = JSON.stringify(data, null, 2);
    }
    return data;
  } catch (err) {
    if (out) {
      out.className = 'error';
      out.textContent = String(err.message || err);
    }
    throw err;
  }
}

function fillSampleIds(data) {
  if (!data || !data.ids || !data.ids.length) return;
  var idEl = document.getElementById('id');
  var src = document.getElementById('src');
  var dst = document.getElementById('dst');
  if (idEl) idEl.value = data.ids[0];
  if (src && data.ids[1]) src.value = data.ids[0];
  if (dst && data.ids[1]) dst.value = data.ids[1];
  else if (dst && data.ids.length > 1) dst.value = data.ids[1];
}

document.addEventListener('DOMContentLoaded', setActiveNav);