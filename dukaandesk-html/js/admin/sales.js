(function () {
  const RANGE = () => ({ Today: TODAY, '7 days': daysAgo(6), '30 days': daysAgo(29), All: '0000' }); let q = '', r = '30 days', kind = 'All';
  const label = t => t.kind === 'Online' ? `${t.id} · ${customerOf(t).name}` : `${t.id} · ${t.method}`;
  const data = () => txs().filter(t => t.date >= RANGE()[r] && (kind === 'All' || t.kind === kind) && label(t).toLowerCase().includes(q.toLowerCase()));
  const list = () => { const d = data(); $('#sum').innerHTML = Admin.summary([[pkr(d.reduce((a, t) => a + lineTotal(t.items), 0)), `sales value (${r.toLowerCase()})`], [d.length, 'transactions'], [pkr(d.reduce((a, t) => a + lineProfit(t.items), 0)), 'gross profit']]);
    $('#list').innerHTML = Admin.table(['Sale', 'Date', 'Channel', 'Items', '#Amount', ''], d.map(t => `<tr><td><strong>${esc(label(t))}</strong></td><td>${fmtDate(t.date)}</td><td>${t.kind}</td><td>${thumbs(t.items)}</td><td class="num">${pkr(lineTotal(t.items))}</td><td><button class="btn btn--ghost btn--sm" data-d="${t.id}">Details</button></td></tr>`), 'No sales in this period. Record one to see it here.'); };
  Admin.views.sales = function () {
    Admin.main.innerHTML = Admin.head('Sales', 'Online orders (not cancelled) and walk-in sales', '<button class="btn btn--blue" id="rec">Record sale</button>') + '<div id="sum"></div>' + `<div class="bar"><input type="search" id="q" placeholder="Search sale, customer or method" aria-label="Search sales" value="${esc(q)}"><div id="s1"></div><div id="s2"></div></div><div id="list"></div>`;
    rubber($('#s1'), Object.keys(RANGE()), r, v => { r = v; list(); }, 'light'); rubber($('#s2'), ['All', 'Online', 'Walk-in'], kind, v => { kind = v; list(); }, 'light'); list(); $('#rec').onclick = () => Forms.sale(); $('#q').oninput = e => { q = e.target.value; list(); };
    Admin.main.onclick = e => { const b = e.target.closest('[data-d]'); if (!b) return; const t = txs().find(x => x.id === b.dataset.d); modal(`Sale ${t.id}`, `<p>${fmtDate(t.date)} · ${t.kind}${t.method ? ' · ' + esc(t.method) : ' · Cash on Delivery'}</p>${t.items.map(i => `<div class="li">${productMini(prod(i.productId), i.qty)}<span>${pkr((prod(i.productId)?.price || 0) * i.qty)}</span></div>`).join('')}<div class="li"><strong>Total</strong><strong>${pkr(lineTotal(t.items))}</strong></div>`, [{ label: 'Close' }]); };
  };
})();
