/* DukaanDesk — shared data, state, helpers (plain JS). Phase 2: replace load()/save() with API calls. */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pkr = n => 'Rs. ' + Math.round(n).toLocaleString('en-PK');
const pad = n => String(n).padStart(2, '0'), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const TODAY = iso(new Date()), MONTH = TODAY.slice(0, 7);
const daysAgo = n => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - n); return iso(d); };
const fmtDate = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtPhone = p => { const d = String(p).replace(/\D/g, '').replace(/^92/, '0'); return /^03\d{9}$/.test(d) ? d.slice(0, 4) + '-' + d.slice(4) : p; };
const isPkMobile = p => /^03\d{9}$/.test(String(p).replace(/\D/g, '').replace(/^92/, '0'));
const uid = p => p + '-' + Math.random().toString(36).slice(2, 7);
const CITIES = ['Hyderabad', 'Karachi', 'Lahore', 'Islamabad', 'Rawalpindi', 'Faisalabad', 'Multan', 'Peshawar', 'Quetta', 'Sukkur', 'Larkana', 'Other'];
const CATS = ['Clothing', 'Footwear', 'Bags', 'Cosmetics', 'Accessories', 'Electronics', 'Grocery'];
const EXP_CATS = ['Rent', 'Electricity', 'Stock purchase', 'Salary', 'Packaging', 'Transport', 'Other'];

/* ---------- real product photographs only (no generated art). img() shows the whole product (object-fit: contain)
   over a blurred copy of the same photo so differently-shaped photos fill the frame without cropping or stretching. ---------- */
const img = (src, label = '', cls = '') => src
  ? `<div class="img ${cls}"><img class="bg" src="${esc(src)}" alt="" aria-hidden="true" loading="lazy"><img class="fg" src="${esc(src)}" alt="${esc(label)}" loading="lazy" onerror="this.parentNode.classList.add('missing')"></div>`
  : `<div class="img missing ${cls}" role="img" aria-label="${esc(label)}"></div>`;
const thumbs = (items, max = 3) => `<div class="thumbs">${items.slice(0, max).map(i => img(prod(i.productId)?.image, prod(i.productId)?.name || '', 'thumb')).join('')}${items.length > max ? `<span class="thumb-more">+${items.length - max}</span>` : ''}</div>`;
const productMini = (p, q) => `<div class="mini">${img(p?.image, p?.name || '', 'thumb')}<span>${esc(p?.name || 'Removed product')}${q ? ` × ${q}` : ''}</span></div>`;

/* ---------- seed data (Pakistan-focused) ---------- */
const SEED = () => {
  const O = (id, ago, customerId, status, items) => ({ id, date: daysAgo(ago), customerId, status, payment: 'Cash on Delivery', fee: 0, items: items.map(([productId, qty]) => ({ productId, qty })) });
  const S = (id, ago, method, items) => ({ id, date: daysAgo(ago), method, items: items.map(([productId, qty]) => ({ productId, qty })) });
  const products = JSON.parse(JSON.stringify(CATALOG));
  const PO = (id, ago, supplierId, items) => ({ id, date: daysAgo(ago), supplierId, status: 'Received', items: items.map(([productId, qty, cost]) => ({ productId, qty, cost })), total: items.reduce((t, [, q, c]) => t + q * c, 0) });
  const purchases = [PO('PO-104', 7, 's1', [['cl1', 10, 5100], ['cl3', 8, 6200]]), PO('PO-103', 19, 's4', [['el1', 8, 3500], ['el2', 6, 2400]]), PO('PO-102', 31, 's2', [['ac1', 20, 950], ['ac3', 15, 1800]])];
  return {
    shop: { name: 'Al-Noor Collection', owner: 'Imran Qureshi', city: 'Hyderabad, Sindh', phone: '0300-2145678', email: 'imran@alnoorcollection.pk', address: 'Shop 14, Resham Gali, Hyderabad', hours: '10:00 am to 9:00 pm', deliveryFee: 250, freeOver: 5000 },
    products,
    customers: [
      { id: 'c1', name: 'Ayesha Khan', phone: '0321-4455667', email: 'ayesha.khan@gmail.com', city: 'Karachi', address: 'Block 7, Gulshan-e-Iqbal, Karachi' },
      { id: 'c2', name: 'Hamza Raza', phone: '0333-9087612', email: 'hamza.raza@gmail.com', city: 'Lahore', address: 'House 22, Street 5, Johar Town, Lahore' },
      { id: 'c3', name: 'Sana Memon', phone: '0300-3321189', email: 'sana.memon@gmail.com', city: 'Hyderabad', address: 'Latifabad Unit 8, Hyderabad' },
      { id: 'c4', name: 'Bilal Ahmed', phone: '0345-7712034', email: 'bilal.ahmed@gmail.com', city: 'Islamabad', address: 'Sector G-11/3, Islamabad' },
      { id: 'c5', name: 'Maryam Siddiqui', phone: '0312-6600981', email: 'maryam.s@gmail.com', city: 'Karachi', address: 'DHA Phase 5, Karachi' },
      { id: 'c6', name: 'Usman Ali', phone: '0301-5543210', email: 'usman.ali@gmail.com', city: 'Hyderabad', address: 'Qasimabad, Hyderabad' }],
    suppliers: [
      { id: 's1', name: 'Gul Ahmed Wholesale Traders', contact: 'Faisal Shaikh', phone: '0302-8890123', city: 'Karachi', supplies: 'Clothing: lawn, khaddar, dupattas' },
      { id: 's2', name: 'Hyderabad Bangle House', contact: 'Haji Rafiq', phone: '0300-3112244', city: 'Hyderabad', supplies: 'Bangles, jewellery, accessories' },
      { id: 's3', name: 'Lahore Leather Works', contact: 'Tariq Mehmood', phone: '0321-4009876', city: 'Lahore', supplies: 'Footwear, handbags' },
      { id: 's4', name: 'Saddar Electronics Hub', contact: 'Adnan Qadri', phone: '0333-2201845', city: 'Karachi', supplies: 'Earbuds, power banks, gadgets' }],
    orders: [O('DD-1042', 0, 'c1', 'Pending', [['cl1', 1], ['ac1', 1]]), O('DD-1041', 0, 'c3', 'Pending', [['bg3', 1]]), O('DD-1040', 1, 'c2', 'Processing', [['el5', 1]]), O('DD-1039', 2, 'c5', 'Processing', [['bg1', 1], ['cs7', 2]]), O('DD-1038', 3, 'c4', 'Completed', [['cl4', 1]]), O('DD-1037', 5, 'c6', 'Completed', [['gr8', 1], ['gr4', 1], ['gr1', 3]]), O('DD-1036', 8, 'c1', 'Completed', [['ft3', 1]]), O('DD-1035', 11, 'c3', 'Cancelled', [['ft8', 1]]), O('DD-1034', 12, 'c2', 'Completed', [['cl2', 2], ['ac3', 1]]), O('DD-1033', 14, 'c5', 'Completed', [['bg2', 1], ['cs1', 1]]), O('DD-1032', 16, 'c6', 'Completed', [['el1', 2]]), O('DD-1031', 19, 'c4', 'Completed', [['cl9', 1]]), O('DD-1030', 22, 'c1', 'Completed', [['cs9', 3], ['cs3', 1]]), O('DD-1029', 25, 'c3', 'Completed', [['cl10', 2], ['ft5', 1]])],
    sales: [S('S-310', 0, 'Cash', [['cs10', 3], ['cs2', 2]]), S('S-309', 1, 'Cash', [['cl6', 1]]), S('S-308', 2, 'Easypaisa', [['gr3', 2], ['gr11', 2]]), S('S-307', 4, 'Easypaisa', [['ac4', 2]]), S('S-306', 6, 'Cash', [['ac1', 2], ['bg6', 1]]), S('S-305', 9, 'Cash', [['cs9', 4]]), S('S-304', 13, 'JazzCash', [['el3', 1]]), S('S-303', 15, 'Cash', [['gr9', 2]]), S('S-302', 18, 'Cash', [['cs12', 2]]), S('S-301', 21, 'Cash', [['gr10', 1], ['cs8', 1]]), S('S-300', 24, 'Easypaisa', [['bg4', 1]]), S('S-299', 27, 'Cash', [['gr7', 3]])],
    expenses: [{ id: 'e1', date: daysAgo(2), category: 'Rent', amount: 45000, description: 'Monthly shop rent' }, { id: 'e2', date: daysAgo(4), category: 'Electricity', amount: 18400, description: 'HESCO bill' }, { id: 'e3', date: daysAgo(7), category: 'Stock purchase', amount: purchases[0].total, description: 'Clothing restock from Gul Ahmed Wholesale (PO-104)' }, { id: 'e4', date: daysAgo(9), category: 'Salary', amount: 30000, description: 'Helper salary' }, { id: 'e5', date: daysAgo(12), category: 'Packaging', amount: 4200, description: 'Delivery boxes and tape' }, { id: 'e6', date: daysAgo(15), category: 'Transport', amount: 6500, description: 'Rider charges, Karachi parcels' }, { id: 'e7', date: daysAgo(19), category: 'Stock purchase', amount: purchases[1].total, description: 'Smart watches and power banks, Saddar (PO-103)' }, { id: 'e8', date: daysAgo(23), category: 'Other', amount: 3200, description: 'Shop cleaning and repairs' }],
    stockHistory: [{ id: 'h1', date: daysAgo(3), productId: 'el2', change: -4, reason: 'Sold out via orders' }, { id: 'h2', date: daysAgo(7), productId: 'cl1', change: 10, reason: 'Restock from supplier' }, { id: 'h3', date: daysAgo(19), productId: 'el1', change: 8, reason: 'Restock from supplier' }],
    purchases,
  };
};
const KEY = 'dukaandesk-html:v2'; // v2: real-photo catalog (old v1 demo data is ignored)
const load = () => { try { const s = JSON.parse(localStorage.getItem(KEY)); return s && s.purchases ? s : null; } catch { return null; } };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch { /* storage unavailable */ } };
let DB = load() || SEED();
const resetDemo = () => { try { localStorage.removeItem(KEY); localStorage.removeItem('dd:chats'); localStorage.removeItem('dd:cart'); } catch { } DB = SEED(); };
const prod = id => DB.products.find(p => p.id === id);

/* ---------- shared derivations: admin, reports, landing and DeskAI all use these so figures never disagree ---------- */
const lineTotal = items => items.reduce((t, i) => t + (prod(i.productId)?.price || 0) * i.qty, 0);
const lineProfit = items => items.reduce((t, i) => t + ((prod(i.productId)?.price || 0) - (prod(i.productId)?.cost || 0)) * i.qty, 0);
const orderTotal = o => lineTotal(o.items) + (o.fee || 0);
const lowStock = () => DB.products.filter(p => p.status === 'Active' && p.stock <= p.reorderAt);
const stockState = p => p.stock === 0 ? 'Out' : p.stock <= p.reorderAt ? 'Low' : 'OK';
const customerOf = o => o.customer || DB.customers.find(c => c.id === o.customerId) || { name: 'Customer', phone: '', address: '' };
const txs = () => [...DB.orders.filter(o => o.status !== 'Cancelled').map(o => ({ ...o, kind: 'Online' })), ...DB.sales.map(s => ({ ...s, kind: 'Walk-in' }))].sort((a, b) => b.date.localeCompare(a.date));
const unitsSold = list => { const m = {}; list.forEach(t => t.items.forEach(i => m[i.productId] = (m[i.productId] || 0) + i.qty)); return m; };
const allCustomers = () => { const g = DB.orders.filter(o => o.customer).map(o => ({ ...o.customer, id: 'g-' + fmtPhone(o.customer.phone), phone: fmtPhone(o.customer.phone) })); return [...DB.customers, ...g.filter((x, i) => g.findIndex(y => y.id === x.id) === i)]; };
const ordersOf = c => DB.orders.filter(o => o.customerId === c.id || (o.customer && 'g-' + fmtPhone(o.customer.phone) === c.id));
const nextOrderId = () => 'DD-' + (Math.max(1000, ...DB.orders.map(o => +o.id.slice(3) || 0)) + 1);
const bump = (items, k, reason) => { items.forEach(i => { const p = prod(i.productId); if (p) { p.stock = Math.max(0, p.stock + k * i.qty); DB.stockHistory.unshift({ id: uid('h'), date: TODAY, productId: i.productId, change: k * i.qty, reason }); } }); };
const addOrder = o => { DB.orders.unshift(o); bump(o.items, -1, 'Order ' + o.id); save(); };
const setStatus = (id, st) => { const o = DB.orders.find(x => x.id === id); if (!o || o.status === st) return; if (st === 'Cancelled') bump(o.items, 1, id + ' cancelled'); else if (o.status === 'Cancelled') bump(o.items, -1, id + ' reinstated'); o.status = st; save(); };
const deliveryFee = sub => sub === 0 || sub >= DB.shop.freeOver ? 0 : DB.shop.deliveryFee;

/* ---------- cart ---------- */
const cartGet = () => { try { return JSON.parse(localStorage.getItem('dd:cart')) || []; } catch { return []; } };
const cartSet = c => { try { localStorage.setItem('dd:cart', JSON.stringify(c)); } catch { } };
const cartAdd = (id, q = 1) => { const c = cartGet(), l = c.find(x => x.id === id); l ? l.qty += q : c.push({ id, qty: q }); cartSet(c); };
const cartCount = () => cartGet().reduce((t, i) => t + i.qty, 0);

/* ---------- auth (PROTOTYPE ONLY: no real security) ---------- */
const DEMO = { email: 'imran@alnoorcollection.pk', password: 'demo1234', owner: 'Imran Qureshi' };
const session = () => { try { return JSON.parse(localStorage.getItem('dd:session')); } catch { return null; } };
const setSession = s => { try { s ? localStorage.setItem('dd:session', JSON.stringify(s)) : localStorage.removeItem('dd:session'); } catch { } };

/* ---------- UI helpers: toast, modal, confirm, form modal ---------- */
function toast(msg, tone = '') { let box = $('.toasts'); if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); } const t = document.createElement('div'); t.className = 'toast ' + tone; t.textContent = msg; box.appendChild(t); setTimeout(() => t.remove(), 3500); }
function modal(title, body, actions = []) {
  const back = document.createElement('div'); back.className = 'modal-back';
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3><div class="mbody">${body}</div><div class="modal-actions"></div></div>`;
  const close = () => { back.remove(); document.removeEventListener('keydown', key); }; const key = e => e.key === 'Escape' && close();
  actions.forEach(a => { const b = document.createElement('button'); b.className = 'btn ' + (a.cls || ''); b.textContent = a.label; b.onclick = () => { if (!a.onClick || a.onClick(back) !== false) close(); }; $('.modal-actions', back).appendChild(b); });
  back.addEventListener('mousedown', e => e.target === back && close()); document.addEventListener('keydown', key); document.body.appendChild(back);
  (back.querySelector('input,select,textarea,.btn') || back).focus?.(); return { el: back, close };
}
const confirmBox = (title, msg, label, fn) => modal(title, `<p>${esc(msg)}</p>`, [{ label: 'Keep it', cls: 'btn--ghost' }, { label, cls: 'btn--danger', onClick: () => { fn(); } }]);
const showErr = (el, m) => { let e = $('.form-err', el); if (!e) { e = document.createElement('p'); e.className = 'err form-err'; e.setAttribute('role', 'alert'); $('.mbody', el).appendChild(e); } e.textContent = m; };
// fields: [{k,label,type,options,value,ph,half}] ; onSave(values) returns an error string to keep the dialog open.
function formModal(title, fields, onSave, saveLabel = 'Save') {
  const inp = f => { const v = f.value ?? ''; if (f.type === 'select') return `<select id="f_${f.k}">${f.options.map(o => { const [ov, ol] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(ov)}"${String(ov) === String(v) ? ' selected' : ''}>${esc(ol)}</option>`; }).join('')}</select>`; if (f.type === 'textarea') return `<textarea id="f_${f.k}">${esc(v)}</textarea>`; return `<input id="f_${f.k}" type="${f.type || 'text'}" value="${esc(v)}" placeholder="${esc(f.ph || '')}" ${f.min !== undefined ? `min="${f.min}"` : ''}${f.max ? ` max="${f.max}"` : ''}>`; };
  const html = `<div class="form">${fields.map(f => `<label class="field" for="f_${f.k}">${esc(f.label)}${inp(f)}</label>`).join('')}</div>`;
  return modal(title, html, [{ label: 'Cancel', cls: 'btn--ghost' }, { label: saveLabel, cls: 'btn--blue', onClick: el => { const vals = {}; fields.forEach(f => vals[f.k] = $('#f_' + f.k, el).value); const err = onSave(vals); if (err) { showErr(el, err); return false; } } }]);
}
/* Rows of product + qty (+cost) used by sale / order / purchase dialogs. Returns {html, read(el)} */
function itemRows(opts = {}) {
  const list = DB.products.filter(p => opts.cost || p.status === 'Active');
  const row = (pid, q, c) => `<div class="line-row"><select class="lr-p">${list.map(p => `<option value="${p.id}"${p.id === pid ? ' selected' : ''}>${esc(p.name)}${opts.cost ? '' : ' (' + p.stock + ')'}</option>`).join('')}</select><input class="lr-q" type="number" min="1" value="${q}" aria-label="Quantity">${opts.cost ? `<input class="lr-c" type="number" min="0" value="${c}" aria-label="Unit cost">` : ''}<button type="button" class="btn btn--ghost btn--sm lr-x" aria-label="Remove line">×</button></div>`;
  return {
    html: `<div class="lines">${row(list.find(p => opts.cost || p.stock > 0)?.id, 1, list[0]?.cost)}</div><button type="button" class="link lr-add">+ Add another product</button>`,
    bind(el) { const box = $('.lines', el); $('.lr-add', el).onclick = () => box.insertAdjacentHTML('beforeend', row(list[0].id, 1, list[0].cost)); box.onclick = e => { if (e.target.classList.contains('lr-x') && box.children.length > 1) e.target.parentNode.remove(); }; box.onchange = e => { if (e.target.classList.contains('lr-p') && opts.cost) $('.lr-c', e.target.parentNode).value = prod(e.target.value).cost; }; },
    read(el) { return $$('.line-row', el).map(r => ({ productId: $('.lr-p', r).value, qty: +$('.lr-q', r).value, cost: $('.lr-c', r) ? +$('.lr-c', r).value : undefined })); },
  };
}
const mergeItems = rows => Object.values(rows.reduce((m, r) => { m[r.productId] = { productId: r.productId, qty: (m[r.productId]?.qty || 0) + r.qty }; return m; }, {}));
const checkItems = (rows, limit = true) => { for (const r of rows) { const p = prod(r.productId); if (!p || !(r.qty >= 1) || !Number.isInteger(r.qty)) return 'Each line needs a product and a whole quantity of 1 or more.'; if (limit && r.qty > p.stock) return `Only ${p.stock} of ${p.name} in stock.`; } return ''; };
