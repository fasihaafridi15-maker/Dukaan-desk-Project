/* Customer storefront: hash router (#/ , #/product/:id, #/cart, #/checkout, #/confirmation/:id) */
(function () {
  const root = document.documentElement; const applyTheme = t => { root.dataset.theme = t; $('#theme').textContent = t === 'dark' ? 'Light' : 'Dark'; };
  applyTheme(localStorage.getItem('dd:theme') || 'light'); $('#theme').onclick = () => { const t = root.dataset.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('dd:theme', t); applyTheme(t); };
  const view = $('#view'), S = DB.shop;
  $('#shopName').textContent = S.name; $('#strip').textContent = `Cash on Delivery across Pakistan · Free delivery over ${pkr(S.freeOver)}`;
  $('#foot').innerHTML = `<div><strong>${esc(S.name)}</strong><p>${esc(S.address)}<br>${esc(S.phone)} · ${esc(S.hours)}</p></div><div><strong>Delivery</strong><p>Cash on Delivery · 3 to 5 working days<br>Karachi, Lahore, Islamabad and more</p></div><p>Online store powered by <a href="index.html">DukaanDesk</a>. Demo store: no real orders or payments.</p>`;
  const route = () => { const h = location.hash.replace(/^#/, '') || '/'; const [path, qs] = h.split('?'); return { parts: path.split('/').filter(Boolean), params: new URLSearchParams(qs || '') }; };
  const active = () => DB.products.filter(p => p.status === 'Active');
  const cartLines = () => { const lines = cartGet().map(i => ({ p: prod(i.id), qty: i.qty })).filter(l => l.p && l.p.status === 'Active' && l.p.stock > 0).map(l => ({ ...l, qty: Math.min(l.qty, l.p.stock) })); const sub = lines.reduce((t, l) => t + l.p.price * l.qty, 0), fee = deliveryFee(sub); return { lines, sub, fee, total: sub + fee }; };
  const updCart = () => { const n = cartCount(), b = $('#cartCount'); b.textContent = n; b.hidden = !n; };
  const card = p => `<article class="pc"><a href="#/product/${p.id}"><div style="position:relative">${img(p.image, p.name)}${p.stock < 1 ? '<span class="badge">Sold out</span>' : p.stock <= p.reorderAt ? `<span class="badge low">Only ${p.stock} left</span>` : ''}</div><small>${esc(p.category)}</small><h3>${esc(p.name)}</h3></a><div class="pc-foot"><div class="price">${pkr(p.price)}</div><button class="btn btn--sm" data-add="${p.id}" ${p.stock < 1 ? 'disabled' : ''}>${p.stock < 1 ? 'Sold out' : 'Add to cart'}</button></div></article>`;
  const summary = (c, withLines) => `<aside class="sum" aria-label="Order summary"><h2>Order summary</h2>${withLines ? c.lines.map(l => `<div class="sl">${productMini(l.p, l.qty)}<span>${pkr(l.p.price * l.qty)}</span></div>`).join('') : ''}<div><span>Subtotal</span><span>${pkr(c.sub)}</span></div><div><span>Delivery</span><span>${c.fee ? pkr(c.fee) : 'Free'}</span></div><div class="tot"><span>Total</span><span>${pkr(c.total)}</span></div><small class="note">Pay Cash on Delivery. Free delivery over ${pkr(S.freeOver)}.</small></aside>`;

  function home(params) {
    const cat = params.get('cat') || 'All', q = (params.get('q') || '').toLowerCase(), list = active().filter(p => (cat === 'All' || p.category === cat) && (p.name + p.category + p.description).toLowerCase().includes(q)), browse = cat !== 'All' || q;
    const feat = [prod('cl1'), prod('cl2')], rep = c => active().find(p => p.category === c), few = lowStock().filter(p => p.stock > 0 && p.status === 'Active').slice(0, 4), under = active().filter(p => p.price <= 1500 && p.stock > 0).slice(0, 4);
    view.innerHTML = (!browse ? `<section class="st-hero" aria-label="${esc(S.name)} featured collection"><div class="st-hero-copy"><small>${esc(S.name)} · Winter Edit</small><h1>Lawn, khaddar and everyday essentials.</h1><p>Picked in Hyderabad, delivered across Pakistan. Pay when it arrives.</p><div class="row"><a class="btn" href="#/?cat=Clothing">Shop clothing</a><a class="btn btn--ghost" href="#shop" id="shopBtn">Browse everything</a></div></div>
      <div class="st-hero-media"><a class="hm-main" href="#/product/${feat[0].id}" aria-label="${esc(feat[0].name)}">${img(feat[0].image, feat[0].name)}<span class="hm-cap"><strong>${esc(feat[0].name)}</strong>${pkr(feat[0].price)}</span></a><a class="hm-inset" href="#/product/${feat[1].id}" aria-label="${esc(feat[1].name)}">${img(feat[1].image, feat[1].name)}</a></div></section>
      <section class="st-wrap"><h2 class="st-h">Shop by category</h2><div class="st-tiles">${CATS.map(c => { const p = rep(c); return p ? `<a class="st-tile" href="#/?cat=${encodeURIComponent(c)}">${img(prod(CATEGORY_COVER[c])?.image || p.image, c)}<span>${esc(c)}</span></a>` : ''; }).join('')}</div></section>` : '') +
      `<section class="st-wrap" id="shop"><div class="st-top"><h2 class="st-h">${q ? `Results for “${esc(params.get('q'))}”` : cat === 'All' ? 'All products' : esc(cat)}</h2><span class="st-count">${list.length} item${list.length === 1 ? '' : 's'}</span></div><div class="st-filter"><div id="seg"></div></div>
      ${list.length ? `<div class="st-grid">${list.map(card).join('')}</div>` : `<div class="empty"><h3>Nothing matches yet</h3><p>Try another category or a shorter search.</p><a class="btn" href="#/">See everything</a></div>`}</section>` +
      (!browse && few.length ? `<section class="st-wrap st-band"><h2 class="st-h">Last few pieces</h2><div class="st-grid">${few.map(card).join('')}</div></section>` : '') + (!browse && under.length ? `<section class="st-wrap"><h2 class="st-h">Under Rs. 1,500</h2><div class="st-grid">${under.map(card).join('')}</div></section>` : '');
    rubber($('#seg'), ['All', ...CATS], cat, c => { location.hash = c === 'All' ? '#/' : '#/?cat=' + encodeURIComponent(c); }, 'warm');
    $('#shopBtn') && ($('#shopBtn').onclick = e => { e.preventDefault(); $('#shop').scrollIntoView({ behavior: 'smooth' }); });
  }

  function detail(id) {
    const p = prod(id); if (!p || p.status !== 'Active') { view.innerHTML = `<div class="st-wrap"><h1>Product not found</h1><p><a class="link" href="#/">Back to the shop</a></p></div>`; return; }
    const imgs = p.images?.length ? p.images : [p.image], rel = active().filter(x => x.category === p.category && x.id !== p.id).slice(0, 4);
    const state = p.stock < 1 ? 'Out of stock' : p.stock <= p.reorderAt ? `Only ${p.stock} left` : 'In stock', color = p.stock < 1 ? 'var(--danger)' : p.stock <= p.reorderAt ? '#B45309' : 'var(--success)'; let qty = 1, v = 0;
    view.innerHTML = `<div class="st-wrap"><nav class="crumbs" aria-label="Breadcrumb"><a href="#/">Shop</a> / <a href="#/?cat=${encodeURIComponent(p.category)}">${esc(p.category)}</a> / ${esc(p.name.split(' — ')[0])}</nav><div class="pd"><div><div id="main"></div><div class="pd-thumbs" id="thumbs"></div></div>
      <div class="pd-info"><small>${esc(p.category)} · ${esc(p.sku)}</small><h1>${esc(p.name)}</h1><div class="pd-price">${pkr(p.price)}</div><p>${esc(p.description)}</p><strong style="color:${color}">${state}</strong>
      <div class="row"><div class="qty"><button id="dec" aria-label="Decrease quantity">−</button><span id="qv" aria-live="polite">1</span><button id="inc" aria-label="Increase quantity">+</button></div><button class="btn btn--blue" id="addBtn" ${p.stock < 1 ? 'disabled' : ''}>Add to cart</button></div>
      <ul class="pd-facts"><li>Cash on Delivery</li><li>Delivery in 3 to 5 working days</li><li>Free delivery over ${pkr(S.freeOver)}, otherwise ${pkr(S.deliveryFee)}</li></ul></div></div>
      ${rel.length ? `<h2 class="st-h" style="margin-top:var(--s8)">You may also like</h2><div class="st-grid">${rel.map(card).join('')}</div>` : ''}</div>`;
    const draw = () => { $('#main').innerHTML = img(imgs[v], p.name, 'pd-main'); $('#thumbs').innerHTML = imgs.length > 1 ? imgs.map((u, i) => `<button class="${i === v ? 'on' : ''}" data-v="${i}" aria-label="Show photo ${i + 1}" aria-pressed="${i === v}">${img(u, '')}</button>`).join('') : ''; }; draw();
    $('#thumbs').onclick = e => { const b = e.target.closest('button'); if (b) { v = +b.dataset.v; draw(); } };
    $('#dec').onclick = () => { qty = Math.max(1, qty - 1); $('#qv').textContent = qty; }; $('#inc').onclick = () => { qty = Math.min(p.stock, qty + 1); $('#qv').textContent = qty; };
    $('#addBtn').onclick = () => { cartAdd(p.id, qty); updCart(); toast(`${qty} added to cart`); };
  }
  function cart() {
    const c = cartLines(); if (!c.lines.length) { view.innerHTML = `<div class="st-wrap"><div class="empty"><h3>Your cart is empty</h3><p>Add a few things you like.</p><a class="btn" href="#/">Continue shopping</a></div></div>`; return; }
    view.innerHTML = `<div class="st-wrap"><h1 class="st-h1">Your cart</h1><div class="ct"><div>${c.lines.map(({ p, qty }) => `<div class="ct-line"><a href="#/product/${p.id}">${img(p.image, p.name)}</a><div><a href="#/product/${p.id}" style="text-decoration:none"><strong>${esc(p.name)}</strong></a><div>${pkr(p.price)}</div><div class="row" style="margin-top:8px"><div class="qty"><button data-q="${p.id}" data-d="-1" aria-label="Decrease ${esc(p.name)}">−</button><span>${qty}</span><button data-q="${p.id}" data-d="1" ${qty >= p.stock ? 'disabled' : ''} aria-label="Increase ${esc(p.name)}">+</button></div><button class="btn btn--ghost btn--sm" data-rm="${p.id}">Remove</button></div></div><strong>${pkr(p.price * qty)}</strong></div>`).join('')}<a href="#/" class="link" style="display:inline-block;margin-top:var(--s5)">← Continue shopping</a></div>
      <div style="display:grid;gap:var(--s4)">${summary(c)}<a class="btn btn--blue" href="#/checkout">Checkout</a></div></div></div>`;
  }
  function checkout() {
    const c = cartLines(); if (!c.lines.length) { location.hash = '#/cart'; return; }
    view.innerHTML = `<div class="st-wrap"><h1 class="st-h1">Checkout</h1><div class="ct"><form class="form" id="co" novalidate>
      <div class="field"><label for="name">Full name</label><input id="name" autocomplete="name"><span class="err" id="name-e" role="alert"></span></div>
      <div class="form two"><div class="field"><label for="email">Email</label><input id="email" type="email" autocomplete="email"><span class="err" id="email-e" role="alert"></span></div><div class="field"><label for="phone">Mobile number</label><input id="phone" placeholder="0300-1234567" inputmode="tel" autocomplete="tel"><span class="err" id="phone-e" role="alert"></span></div></div>
      <div class="field"><label for="city">City</label><select id="city">${CITIES.map(x => `<option>${x}</option>`).join('')}</select></div>
      <div class="field"><label for="address">Delivery address</label><textarea id="address" placeholder="House 12, Street 4, Latifabad Unit 7"></textarea><span class="err" id="address-e" role="alert"></span></div>
      <fieldset class="pay"><legend>Delivery and payment</legend><label><input type="radio" checked name="pay"> <span><strong>Cash on Delivery</strong><br><small>Pay the rider when your order arrives. Estimated delivery: 3 to 5 working days.</small></span></label></fieldset>
      <button class="btn btn--blue" style="height:52px">Place order</button></form>${summary(c, true)}</div></div>`;
    $('#co').onsubmit = e => { e.preventDefault(); const v = k => $('#' + k).value.trim(), errs = {};
      if (v('name').length < 3) errs.name = 'Enter your full name'; if (!/^\S+@\S+\.\S+$/.test(v('email'))) errs.email = 'Enter a valid email'; if (!isPkMobile(v('phone'))) errs.phone = 'Use a Pakistani mobile number like 0300-1234567'; if (v('address').length < 10) errs.address = 'Enter house, street and area';
      ['name', 'email', 'phone', 'address'].forEach(k => { $('#' + k + '-e').textContent = errs[k] || ''; $('#' + k).toggleAttribute('aria-invalid', !!errs[k]); }); const first = Object.keys(errs)[0]; if (first) return $('#' + first).focus();
      const fresh = cartLines(), id = nextOrderId();
      addOrder({ id, date: TODAY, customer: { name: v('name'), email: v('email'), phone: fmtPhone(v('phone')), city: $('#city').value, address: v('address') }, status: 'Pending', payment: 'Cash on Delivery', fee: fresh.fee, items: fresh.lines.map(l => ({ productId: l.p.id, qty: l.qty })) });
      cartSet([]); updCart(); location.hash = '#/confirmation/' + id; };
  }
  function confirmation(id) {
    const o = DB.orders.find(x => x.id === id); if (!o || !o.customer) { view.innerHTML = `<div class="st-wrap"><h1>Order not found</h1><p><a class="link" href="#/">Back to the shop</a></p></div>`; return; }
    view.innerHTML = `<div class="st-wrap" style="max-width:760px"><small class="conf-tag">Order confirmed · ${esc(o.id)}</small><h1 class="st-h1">Thank you, ${esc(o.customer.name.split(' ')[0])}. Your order is placed.</h1><p>Keep <strong>${pkr(orderTotal(o))}</strong> ready for the rider. Estimated delivery: 3 to 5 working days to ${esc(o.customer.city)}.</p>
      <div class="sum" style="margin:var(--s6) 0">${o.items.map(i => `<div class="sl">${productMini(prod(i.productId), i.qty)}<span>${pkr((prod(i.productId)?.price || 0) * i.qty)}</span></div>`).join('')}<div><span>Delivery</span><span>${o.fee ? pkr(o.fee) : 'Free'}</span></div><div class="tot"><span>Total (Cash on Delivery)</span><span>${pkr(orderTotal(o))}</span></div></div>
      <p>Delivering to: ${esc(o.customer.address)}, ${esc(o.customer.city)}<br>We will call ${esc(o.customer.phone)} before dispatch. Placed ${fmtDate(o.date)}.</p><p class="note">Demo store: no real order or payment was created. The order now appears in the shop owner's workspace.</p><a class="btn" href="#/">Continue shopping</a></div>`;
  }
  const render = () => {
    const { parts, params } = route(); const [a, b] = parts; $('#q').value = params.get('q') || '';
    $('#catNav').innerHTML = `<a href="#/" class="${!params.get('cat') && !a ? 'on' : ''}">All</a>` + CATS.map(c => `<a href="#/?cat=${encodeURIComponent(c)}" class="${params.get('cat') === c ? 'on' : ''}">${esc(c)}</a>`).join('');
    if (a === 'product') detail(b); else if (a === 'cart') cart(); else if (a === 'checkout') checkout(); else if (a === 'confirmation') confirmation(b); else home(params);
    updCart(); if (a || params.get('cat') || params.get('q')) scrollTo(0, 0);
  };
  view.addEventListener('click', e => {
    const add = e.target.closest('[data-add]'); if (add) { const p = prod(add.dataset.add); cartAdd(p.id, 1); updCart(); return toast(`${p.name.split(' — ')[0]} added to cart`); }
    const q = e.target.closest('[data-q]'); if (q) { const c = cartGet(), l = c.find(x => x.id === q.dataset.q), p = prod(q.dataset.q); l.qty = Math.max(0, Math.min(p.stock, l.qty + +q.dataset.d)); cartSet(c.filter(x => x.qty > 0)); return render(); }
    const rm = e.target.closest('[data-rm]'); if (rm) { cartSet(cartGet().filter(x => x.id !== rm.dataset.rm)); render(); }
  });
  $('#search').onsubmit = e => { e.preventDefault(); const q = $('#q').value.trim(); location.hash = q ? '#/?q=' + encodeURIComponent(q) : '#/'; };
  addEventListener('hashchange', render); render();
})();
