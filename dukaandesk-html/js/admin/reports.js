(function () {
  const PRESET = { '7 days': 6, '30 days': 29, 'All time': 400 }; let tab = 'Sales', preset = '30 days', from = daysAgo(29), to = TODAY;
  const body = () => {
    const tx = txs().filter(t => t.date >= from && t.date <= to), ex = DB.expenses.filter(e => e.date >= from && e.date <= to);
    const rev = tx.reduce((a, t) => a + lineTotal(t.items), 0), gp = tx.reduce((a, t) => a + lineProfit(t.items), 0), spend = ex.reduce((a, e) => a + e.amount, 0); let h = '';
    if (tab === 'Sales') {
      const span = Math.min(60, Math.round((new Date(to + 'T12:00:00') - new Date(from + 'T12:00:00')) / 864e5) + 1), off = Math.round((new Date(TODAY + 'T12:00:00') - new Date(to + 'T12:00:00')) / 864e5), days = []; for (let i = span - 1; i >= 0; i--) days.push(daysAgo(off + i));
      const data = days.map(d => ({ label: fmtDate(d).slice(0, 6), values: ['Online', 'Walk-in'].map(k => tx.filter(t => t.date === d && t.kind === k).reduce((a, t) => a + lineTotal(t.items), 0)) }));
      h = Admin.summary([[pkr(rev), 'sales value'], [tx.length, 'transactions'], [pkr(gp), 'gross profit']]) + `<section class="panel"><h2>Sales per day</h2>${barChart({ data, series: [{ name: 'Online', color: '#111111' }, { name: 'Walk-in', color: '#2563EB' }], stacked: true, money: true, label: 'Daily sales, online and walk-in' })}</section>`;
    } else if (tab === 'Expenses') {
      const by = {}; ex.forEach(e => by[e.category] = (by[e.category] || 0) + e.amount);
      h = Admin.summary([[pkr(spend), 'expenses'], [ex.length, 'entries'], [pkr(rev - spend), 'sales minus expenses']]) + `<section class="panel"><h2>Expenses by category</h2>${ex.length ? hBarChart({ data: Object.entries(by).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value), label: 'Expenses by category' }) : '<p>No expenses in this period.</p>'}</section>`;
    } else if (tab === 'Inventory') {
      h = Admin.summary([[DB.products.reduce((t, p) => t + p.stock, 0), 'units on hand'], [pkr(DB.products.reduce((t, p) => t + p.stock * p.cost, 0)), 'stock value at cost'], [DB.products.filter(p => stockState(p) !== 'OK').length, 'low or out']]) + `<section class="panel"><h2>Stock against reorder level <small class="note">(14 lowest-stocked products)</small></h2>${barChart({ data: [...DB.products].sort((a, b) => a.stock / Math.max(a.reorderAt, 1) - b.stock / Math.max(b.reorderAt, 1)).slice(0, 14).map(p => ({ label: p.name.slice(0, 16), values: [p.stock, p.reorderAt] })), series: [{ name: 'On hand', color: '#111111' }, { name: 'Reorder at', color: '#F59E0B' }], height: 340, label: 'Stock on hand against reorder level' })}</section>`;
    } else {
      const m = unitsSold(tx), perf = DB.products.map(p => ({ p, q: m[p.id] || 0 })).sort((a, b) => b.q - a.q);
      h = Admin.table(['Product', '#Units sold', '#Revenue', '#Profit', '#In stock'], perf.map(({ p, q }) => `<tr><td>${esc(p.name)}</td><td class="num">${q}</td><td class="num">${pkr(q * p.price)}</td><td class="num">${pkr(q * (p.price - p.cost))}</td><td class="num">${p.stock}</td></tr>`));
    }
    $('#rep').innerHTML = h + '<p class="note" style="margin-top:16px">Figures come from the same demo data as every other page. Sales exclude cancelled orders.</p>';
  };
  Admin.views.reports = function () {
    Admin.main.innerHTML = Admin.head('Reports', `${fmtDate(from)} to ${fmtDate(to)}`) + `<div class="bar"><div id="s1"></div><label class="row note">From <input type="date" id="from" value="${from}" max="${to}"></label><label class="row note">To <input type="date" id="to" value="${to}" min="${from}" max="${TODAY}"></label></div><div class="seg-wrap"><div id="s2"></div></div><div id="rep"></div>`;
    const seg1 = rubber($('#s1'), Object.keys(PRESET), preset, p => { preset = p; from = daysAgo(PRESET[p]); to = TODAY; $('#from').value = from; $('#to').value = to; $('#to').min = from; $('#from').max = to; $('.page-head p').textContent = `${fmtDate(from)} to ${fmtDate(to)}`; body(); }, 'light');
    rubber($('#s2'), ['Sales', 'Expenses', 'Inventory', 'Products'], tab, t => { tab = t; body(); }, 'dark');
    const custom = () => { from = $('#from').value || from; to = $('#to').value || to; preset = ''; seg1.set(''); $('#to').min = from; $('#from').max = to; $('.page-head p').textContent = `${fmtDate(from)} to ${fmtDate(to)}`; body(); };
    $('#from').onchange = custom; $('#to').onchange = custom; body();
  };
})();
