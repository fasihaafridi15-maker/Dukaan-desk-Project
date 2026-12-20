(function () {
  let q = '';
  const spent = c => ordersOf(c).filter(o => o.status !== 'Cancelled').reduce((t, o) => t + orderTotal(o), 0);
  const list = () => $('#list').innerHTML = Admin.table(['Name', 'Phone', 'City', '#Orders', '#Spent', ''], allCustomers().filter(c => (c.name + c.phone + c.city).toLowerCase().includes(q.toLowerCase())).map(c => `<tr><td>${esc(c.name)}</td><td>${esc(fmtPhone(c.phone))}</td><td>${esc(c.city)}</td><td class="num">${ordersOf(c).length}</td><td class="num">${pkr(spent(c))}</td><td><button class="btn btn--ghost btn--sm" data-c="${esc(c.id)}">Details</button></td></tr>`), 'No customers match.');
  Admin.views.customers = function () {
    Admin.main.innerHTML = Admin.head('Customers', `${allCustomers().length} customers, including people who ordered from your storefront`, '<button class="btn btn--blue" id="add">Add customer</button>') + `<div class="bar"><input type="search" id="q" placeholder="Search name, phone or city" aria-label="Search customers" value="${esc(q)}"></div><div id="list"></div>`;
    list(); $('#add').onclick = () => Forms.customer(); $('#q').oninput = e => { q = e.target.value; list(); };
    Admin.main.onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; const c = allCustomers().find(x => x.id === b.dataset.c), os = ordersOf(c), guest = c.id.startsWith('g-');
      const m = modal(c.name, `<p>${esc(fmtPhone(c.phone))}${c.email ? '<br>' + esc(c.email) : ''}<br>${esc(c.address)}</p><h3 style="font-size:1rem;margin:16px 0 4px">Purchase history</h3>${os.length ? os.map(o => `<div class="li"><span>${o.id} · ${fmtDate(o.date)} · ${o.status}</span><strong>${pkr(orderTotal(o))}</strong></div>`).join('') : '<p>No orders yet.</p>'}`, [...(guest ? [] : [{ label: 'Edit', cls: 'btn--ghost', onClick: () => { setTimeout(() => Forms.customer(DB.customers.find(x => x.id === c.id)), 0); } }]), { label: 'Close' }]); };
  };
})();
