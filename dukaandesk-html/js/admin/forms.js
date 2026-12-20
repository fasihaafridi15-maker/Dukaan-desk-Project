/* Reusable admin dialogs (shared by Dashboard quick actions and each module page). Each calls Admin.render() after saving. */
const Forms = {
  product(p) {
    const e = !!p; p = p || { name: '', sku: '', category: CATS[0], price: '', cost: 0, stock: 0, reorderAt: 5, status: 'Active', image: '', description: '' };
    formModal(e ? 'Edit product' : 'Add product', [{ k: 'name', label: 'Name', value: p.name }, { k: 'sku', label: 'SKU', value: p.sku }, { k: 'category', label: 'Category', type: 'select', options: CATS, value: p.category }, { k: 'price', label: 'Price (Rs.)', type: 'number', min: 0, value: p.price }, { k: 'cost', label: 'Cost (Rs.)', type: 'number', min: 0, value: p.cost }, { k: 'stock', label: 'Stock', type: 'number', min: 0, value: p.stock }, { k: 'reorderAt', label: 'Reorder at', type: 'number', min: 0, value: p.reorderAt }, { k: 'status', label: 'Status', type: 'select', options: ['Active', 'Draft'], value: p.status }, { k: 'image', label: 'Image URL (optional)', value: p.image || '', ph: 'images/products/clothing/cl1.jpg' }, { k: 'description', label: 'Description', type: 'textarea', value: p.description }], v => {
      if (v.name.trim().length < 3 || !(+v.price > 0) || !v.sku.trim()) return 'Name, SKU and a price above zero are required.'; if (+v.stock < 0 || +v.cost < 0) return 'Stock and cost cannot be negative.';
      const item = { ...p, ...v, images: v.image ? [v.image] : [], name: v.name.trim(), price: +v.price, cost: +v.cost, stock: Math.floor(+v.stock), reorderAt: Math.floor(+v.reorderAt) }; if (e) Object.assign(DB.products.find(x => x.id === p.id), item); else DB.products.unshift({ ...item, id: uid('p') }); save(); toast(e ? 'Product updated' : 'Product added'); Admin.render();
    }, 'Save product');
  },
  expense(x) {
    const e = !!x; x = x || { category: EXP_CATS[0], amount: '', date: TODAY, description: '' };
    formModal(e ? 'Edit expense' : 'Add expense', [{ k: 'category', label: 'Category', type: 'select', options: EXP_CATS, value: x.category }, { k: 'amount', label: 'Amount (Rs.)', type: 'number', min: 0, value: x.amount }, { k: 'date', label: 'Date', type: 'date', max: TODAY, value: x.date }, { k: 'description', label: 'Description', value: x.description, ph: 'HESCO bill, helper salary…' }], v => {
      if (!(+v.amount > 0) || !v.description.trim() || !v.date) return 'Amount, date and description are required.'; const item = { category: v.category, amount: +v.amount, date: v.date, description: v.description.trim() };
      if (e) Object.assign(DB.expenses.find(y => y.id === x.id), item); else DB.expenses.unshift({ id: uid('e'), ...item }); save(); toast('Expense saved'); Admin.render();
    });
  },
  stock(p) {
    formModal('Update stock', [{ k: 'id', label: 'Product', type: 'select', options: DB.products.map(x => [x.id, `${x.name} (${x.stock} in stock)`]), value: p?.id || DB.products[0]?.id }, { k: 'change', label: 'Change (use a minus to remove)', type: 'number', ph: '10 or -2' }, { k: 'reason', label: 'Reason', ph: 'Restock, damaged, counted again' }], v => {
      const n = parseInt(v.change, 10), pr = prod(v.id); if (!n) return 'Enter a quantity such as 10 or -2.'; if (pr.stock + n < 0) return `Only ${pr.stock} in stock, so you cannot remove ${-n}.`;
      pr.stock += n; DB.stockHistory.unshift({ id: uid('h'), date: TODAY, productId: pr.id, change: n, reason: v.reason.trim() || 'Manual adjustment' }); save(); toast(`${pr.name.split(' — ')[0]}: stock is now ${pr.stock}`); Admin.render();
    }, 'Apply');
  },
  sale() {
    const rows = itemRows(); const m = modal('Record a walk-in sale', `<div class="form">${rows.html}<label class="field" for="method">Payment method<select id="method">${['Cash', 'Easypaisa', 'JazzCash', 'Bank transfer'].map(x => `<option>${x}</option>`).join('')}</select></label></div>`, [{ label: 'Cancel', cls: 'btn--ghost' }, { label: 'Record sale', cls: 'btn--blue', onClick: el => {
      const items = mergeItems(rows.read(el)), bad = checkItems(items); if (bad) { showErr(el, bad); return false; } const id = 'S-' + (Math.max(300, ...DB.sales.map(s => +s.id.slice(2) || 0)) + 1);
      DB.sales.unshift({ id, date: TODAY, method: $('#method', el).value, items }); bump(items, -1, 'Sale ' + id); save(); toast(`Sale ${id} recorded: ${pkr(lineTotal(items))}`); Admin.render(); } }]); rows.bind(m.el);
  },
  order() {
    const rows = itemRows(), cs = DB.customers; const m = modal('Create order', `<div class="form"><label class="field" for="cid">Customer<select id="cid">${cs.map(c => `<option value="${c.id}">${esc(c.name)} · ${esc(c.city)}</option>`).join('')}<option value="new">New customer…</option></select></label>
      <div class="form" id="newc" hidden><div class="form two"><label class="field" for="nn">Name<input id="nn"></label><label class="field" for="np">Mobile<input id="np" placeholder="0300-1234567"></label></div><div class="form two"><label class="field" for="nc">City<select id="nc">${CITIES.map(c => `<option>${c}</option>`).join('')}</select></label><label class="field" for="na">Address<input id="na"></label></div></div>${rows.html}<p class="note">Cash on Delivery. Delivery fee is added automatically.</p></div>`, [{ label: 'Cancel', cls: 'btn--ghost' }, { label: 'Create order', cls: 'btn--blue', onClick: el => {
      const items = mergeItems(rows.read(el)), bad = checkItems(items); if (bad) { showErr(el, bad); return false; } let who = { customerId: $('#cid', el).value };
      if (who.customerId === 'new') { const n = $('#nn', el).value.trim(), ph = $('#np', el).value, a = $('#na', el).value.trim(); if (n.length < 3 || !isPkMobile(ph) || a.length < 10) { showErr(el, 'New customer needs a name, a mobile like 0300-1234567 and an address.'); return false; } who = { customer: { name: n, phone: fmtPhone(ph), city: $('#nc', el).value, address: a, email: '' } }; }
      const id = nextOrderId(); addOrder({ id, date: TODAY, ...who, status: 'Pending', payment: 'Cash on Delivery', fee: deliveryFee(lineTotal(items)), items }); toast(`Order ${id} created`); Admin.render(); } }]);
    rows.bind(m.el); $('#cid', m.el).onchange = e => $('#newc', m.el).hidden = e.target.value !== 'new';
  },
  customer(c) {
    const e = !!c; c = c || { name: '', phone: '', email: '', city: 'Hyderabad', address: '' };
    formModal(e ? 'Edit customer' : 'Add customer', [{ k: 'name', label: 'Name', value: c.name }, { k: 'phone', label: 'Mobile', value: c.phone, ph: '0300-1234567' }, { k: 'email', label: 'Email (optional)', value: c.email || '' }, { k: 'city', label: 'City', type: 'select', options: CITIES, value: c.city }, { k: 'address', label: 'Address', value: c.address }], v => {
      if (v.name.trim().length < 3 || !isPkMobile(v.phone)) return 'Enter a name and a mobile like 0300-1234567.'; if (v.email && !/^\S+@\S+\.\S+$/.test(v.email)) return 'That email does not look right.';
      const item = { ...v, name: v.name.trim(), phone: fmtPhone(v.phone) }; if (e) Object.assign(DB.customers.find(x => x.id === c.id), item); else DB.customers.unshift({ id: uid('c'), ...item }); save(); toast('Customer saved'); Admin.render();
    });
  },
  supplier(s) {
    const e = !!s; s = s || { name: '', contact: '', phone: '', city: 'Karachi', supplies: '' };
    formModal(e ? 'Edit supplier' : 'Add supplier', [{ k: 'name', label: 'Business name', value: s.name }, { k: 'contact', label: 'Contact person', value: s.contact }, { k: 'phone', label: 'Mobile (0300-1234567)', value: s.phone }, { k: 'city', label: 'City', type: 'select', options: CITIES, value: s.city }, { k: 'supplies', label: 'What they supply', value: s.supplies }], v => {
      if (v.name.trim().length < 3 || !isPkMobile(v.phone)) return 'Enter a name and a mobile like 0300-1234567.'; const item = { ...v, name: v.name.trim(), phone: fmtPhone(v.phone) }; if (e) Object.assign(DB.suppliers.find(x => x.id === s.id), item); else DB.suppliers.unshift({ id: uid('s'), ...item }); save(); toast('Supplier saved'); Admin.render();
    });
  },
  purchase(sup) {
    if (!DB.suppliers.length) return toast('Add a supplier first', 'error'); const rows = itemRows({ cost: true });
    const m = modal('Record supplier purchase', `<div class="form"><label class="field" for="sid">Supplier<select id="sid">${DB.suppliers.map(s => `<option value="${s.id}"${s.id === sup?.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label><p class="note" style="margin:0">Product, quantity, unit cost (Rs.)</p>${rows.html}<p class="note">Received stock is added to inventory and the total is logged as a Stock purchase expense.</p></div>`, [{ label: 'Cancel', cls: 'btn--ghost' }, { label: 'Save purchase', cls: 'btn--blue', onClick: el => {
      const items = rows.read(el); if (items.some(r => !(r.qty >= 1) || !Number.isInteger(r.qty) || !(r.cost >= 0))) { showErr(el, 'Each line needs a whole quantity and a unit cost.'); return false; }
      const id = 'PO-' + (Math.max(100, ...DB.purchases.map(p => +p.id.slice(3) || 0)) + 1), total = items.reduce((t, r) => t + r.qty * r.cost, 0), s = DB.suppliers.find(x => x.id === $('#sid', el).value);
      DB.purchases.unshift({ id, date: TODAY, supplierId: s.id, status: 'Received', items, total }); bump(items, 1, 'Purchase ' + id); DB.expenses.unshift({ id: uid('e'), date: TODAY, category: 'Stock purchase', amount: total, description: `${s.name} (${id})` }); save(); toast(`${id} recorded: stock and expenses updated`); Admin.render(); } }]); rows.bind(m.el);
  },
};
