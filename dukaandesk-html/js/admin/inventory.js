(function () {
  let q = '', f = 'All';
  const list = () => { const rows = DB.products.filter(p => (f === 'All' || stockState(p) === f) && (p.name + p.sku).toLowerCase().includes(q.toLowerCase())).map(p => `<tr><td><div class="row" style="flex-wrap:nowrap">${img(p.image, p.name, 'pimg')}<span style="max-width:260px">${esc(p.name)}</span></div></td><td>${esc(p.sku)}</td><td class="num">${p.stock}</td><td class="num">${p.reorderAt}</td><td><span class="tag ${stockState(p)}">${stockState(p)}</span></td><td><button class="btn btn--ghost btn--sm" data-adj="${p.id}">Adjust</button></td></tr>`);
    $('#list').innerHTML = Admin.table(['Product', 'SKU', '#On hand', '#Reorder at', 'Level', ''], rows, 'No products match.');
    const hist = DB.stockHistory.filter(h => (prod(h.productId)?.name || '').toLowerCase().includes(q.toLowerCase())).slice(0, 12); $('#hist').innerHTML = hist.length ? hist.map(h => `<div class="li"><span class="row" style="flex-wrap:nowrap">${img(prod(h.productId)?.image, prod(h.productId)?.name || '', 'thumb')}<span>${esc(prod(h.productId)?.name || 'Removed product')}: <strong style="color:${h.change > 0 ? 'var(--success)' : 'var(--danger)'}">${h.change > 0 ? '+' : ''}${h.change}</strong> · ${esc(h.reason)}</span></span><small>${fmtDate(h.date)}</small></div>`).join('') : '<p>No stock changes found.</p>'; };
  Admin.views.inventory = function () {
    const cnt = k => DB.products.filter(p => stockState(p) === k).length;
    Admin.main.innerHTML = Admin.head('Inventory', '', '<button class="btn btn--blue" id="upd">Update stock</button>') + Admin.summary([[DB.products.length, 'products tracked'], [cnt('Low'), 'low'], [cnt('Out'), 'out of stock'], [pkr(DB.products.reduce((t, p) => t + p.stock * p.cost, 0)), 'stock value at cost']]) +
      `<div class="bar"><input type="search" id="q" placeholder="Search products" aria-label="Search inventory" value="${esc(q)}"><div id="seg"></div></div><div id="list"></div><section class="panel" style="margin-top:var(--s5)"><h2>Stock history</h2><div id="hist"></div></section>`;
    rubber($('#seg'), ['All', 'OK', 'Low', 'Out'], f, v => { f = v; list(); }, 'light'); list(); $('#upd').onclick = () => Forms.stock(); $('#q').oninput = e => { q = e.target.value; list(); };
    Admin.main.onclick = e => { const a = e.target.closest('[data-adj]'); if (a) Forms.stock(prod(a.dataset.adj)); };
  };
})();
