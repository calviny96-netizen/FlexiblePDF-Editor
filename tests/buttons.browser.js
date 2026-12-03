// Run in the app's browser context. Long button labels in a report table must
// stay inside their own cell (regression: <input type=button> in column A
// overlapped the neighbouring columns).
(async () => {
  const { paginateHTML } = await import('/pagination.js');
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const page = { widthCm: 29.7, heightCm: 21, marginTop: 1, marginBottom: 1, marginLeft: 1, marginRight: 1 };
  const label = 'GOR Serbaguna Bojonegoro Kabupaten Bojonegoro Jawa Timur Indonesia';
  const cells = n => Array.from({ length: n }, (_, i) => `<td>Isi ${i}</td>`).join('');
  const html = `<table>
    <thead><tr><th>Nama</th>${Array.from({ length: 10 }, (_, i) => `<th>Kolom ${i}</th>`).join('')}</tr></thead>
    <tbody>
      <tr><td><input type="button" value="${label}" style="background:#DCFCE7"></td>${cells(10)}</tr>
      <tr><td><button style="white-space:nowrap">${'TanpaSpasi'.repeat(8)}</button></td>${cells(10)}</tr>
      <tr><td><input type="submit" class="badge" value="${label}"></td>${cells(10)}</tr>
    </tbody></table>`;
  const pages = paginateHTML(html, '', '', () => page, "font-family:'Instrument Sans',Arial;font-size:10.5pt;", {});
  const host = document.createElement('div');
  host.className = 'doc-body';
  host.style.cssText = `width:${page.widthCm - 2}cm;font-family:'Instrument Sans',Arial;font-size:10.5pt;`;
  host.innerHTML = pages.map(p => p.html).join('');
  document.body.append(host);
  try {
    assert(!host.querySelector('input[type=button],input[type=submit]'), 'button inputs left unconverted');
    const spans = host.querySelectorAll('.doc-btn');
    assert(spans.length === 2, 'expected 2 converted buttons, got ' + spans.length);
    assert(spans[0].textContent === label, 'button label lost');
    assert(spans[0].style.background, 'inline style lost');
    assert(spans[1].classList.contains('badge'), 'class lost');
    for (const el of host.querySelectorAll('.doc-btn, button')) {
      const cell = el.closest('td').getBoundingClientRect();
      const box = el.getBoundingClientRect();
      assert(box.left >= cell.left - 0.5 && box.right <= cell.right + 0.5, `button overflows its cell (${box.right.toFixed(1)} > ${cell.right.toFixed(1)})`);
      assert(box.height > 20, 'long label did not wrap');
    }
    return { buttonsChecked: host.querySelectorAll('.doc-btn, button').length, pages: pages.length };
  } finally { host.remove(); }
})()
