/* Landing page: intro, nav drawer, dynamic sections (all figures come from the shared DB) */
(function () {
  document.documentElement.dataset.theme = 'light';
  const intro = $('#intro'); let entered = false;
  const seen = (() => { try { return sessionStorage.getItem('dd:intro') === '1' || !!location.hash; } catch { return true; } })();
  const enter = () => { if (entered) return; entered = true; try { sessionStorage.setItem('dd:intro', '1'); } catch { } intro.classList.add('gone'); intro.setAttribute('aria-hidden', 'true'); setTimeout(() => intro.remove(), 600); scrollTo(0, 0); document.body.style.overflow = ''; };
  if (seen) intro.remove(); else { document.body.style.overflow = 'hidden'; gradientAscii($('#introAscii'), { cell: 13 }); $('#introSkip').onclick = enter; fuseButton($('#introFuse'), enter); $('#introFuse').classList.add('light'); $('#introSkip').focus(); }
  gradientAscii($('#heroAscii'), { cell: 12 }); gradientAscii($('#finalAscii'), { cell: 12 });
  fuseButton($('#finalFuse'), () => location.href = 'register.html');

  const burger = $('#burger'), drawer = $('#drawer');
  const setNav = on => { burger.classList.toggle('on', on); burger.setAttribute('aria-expanded', on); burger.setAttribute('aria-label', on ? 'Close menu' : 'Open menu'); drawer.classList.toggle('on', on); drawer.setAttribute('aria-hidden', !on); $$('a', drawer).forEach(a => a.tabIndex = on ? 0 : -1); };
  setNav(false); burger.onclick = () => setNav(!burger.classList.contains('on')); $$('a', drawer).forEach(a => a.onclick = () => setNav(false)); addEventListener('keydown', e => e.key === 'Escape' && setNav(false));

  const ph = id => img(prod(id).image, prod(id).name);
  const CAPS = [['Sell online.', 'Your own storefront with Cash on Delivery'], ['Count your stock.', 'A reorder level for every product'], ['Fulfil every order.', 'Pending to completed in one tap'], ['Know your numbers.', 'Sales, expenses and profit']];
  const KINDS = { All: ['cl3', 'ft4', 'bg3', 'el4'], Clothing: ['cl3', 'cl7', 'cl5', 'cl9'], Grocery: ['gr2', 'gr9', 'gr4', 'gr10'], Electronics: ['el1', 'el4', 'el2', 'el7'], Beauty: ['cs1', 'cs7', 'cs4', 'cs11'] };
  const drawTiles = kind => { $('#tiles').innerHTML = CAPS.map(([t, c], i) => `<div class="tile"><h3>${t}</h3><div class="cap" data-cap="${esc(c)}">${ph(KINDS[kind][i])}</div></div>`).join(''); };
  drawTiles('All'); rubber($('#kindSeg'), Object.keys(KINDS), 'All', drawTiles, 'light');

  const FLIPS = [['01', 'Products', 'dark', 'Every item, one list.', 'Add products with price, cost, SKU and photo. Search by name, filter by category, edit or retire in seconds.'], ['02', 'Inventory', 'warm', 'Know before it runs out.', 'Set a reorder level per product. Low and out-of-stock items surface on your dashboard, with a history of every adjustment.'], ['03', 'Orders', 'red', 'From message to doorstep.', 'Online Cash on Delivery orders land with the customer, phone and address. Move each from Pending to Completed.'], ['04', 'Sales & expenses', 'light', 'Record the day honestly.', 'Log walk-in sales by cash, Easypaisa or JazzCash. Track rent, HESCO bills, salaries and stock purchases.'], ['05', 'Customers', 'dark', 'Remember who buys.', 'Every buyer with their phone, city and purchase history, including people who ordered from your storefront.'], ['06', 'Reports', 'warm', 'A page, not an evening.', 'Sales, expenses, stock and best sellers for the last week, month or everything, with charts you can read at a glance.']];
  $('#flips').innerHTML = FLIPS.map(([n, t, tone, line, body]) => `<div class="flip ${tone}"><div class="flip-in"><div class="flip-face flip-front"><small>${n}</small><h3>${t}</h3><button type="button" class="flip-btn" data-to="back" aria-label="Show details: ${t}">See how +</button></div><div class="flip-face flip-back"><small>${t}</small><div><h3 style="font-size:1.6rem;margin-bottom:12px">${line}</h3><p>${body}</p></div><button type="button" class="flip-btn" data-to="front" aria-label="Back to ${t}">Back ←</button></div></div></div>`).join(''); initFlips();
  $('#trio').innerHTML = ph('bg3') + ph('cl3') + ph('el4');

  const low = lowStock().sort((a, b) => a.stock - b.stock);
  $('#bigNum').textContent = low.length; $('#lowList').innerHTML = low.slice(0, 4).map(p => `<li><span>${esc(p.name)}</span><b>${p.stock} left</b></li>`).join('');
  $('#lowText').textContent = `${low.length} products at this demo shop are at or below their reorder level right now. Set the level once and DukaanDesk keeps watch.`;
  const mon = DB.expenses.filter(e => e.date.startsWith(MONTH)), by = {}; mon.forEach(e => by[e.category] = (by[e.category] || 0) + e.amount);
  $('#ledger').innerHTML = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, v]) => `<div><span>${esc(c)}</span><strong>${pkr(v)}</strong></div>`).join('') + `<div><span>Recorded expenses this month</span><strong>${pkr(mon.reduce((t, e) => t + e.amount, 0))}</strong></div>`;
  const cats = [...new Set(DB.products.map(p => p.category))];
  carousel($('#ring'), cats.map(c => ({ title: c, sub: DB.products.filter(x => x.category === c).length + ' products', tone: '#F5F5F2', art: img(prod(CATEGORY_COVER[c]).image, c), href: 'store.html#/?cat=' + encodeURIComponent(c) })));
  $('#showGrid').innerHTML = DB.products.filter(p => p.status === 'Active').slice(0, 4).map(p => `<a href="store.html#/product/${p.id}">${img(p.image, p.name)}<h3>${esc(p.name)}</h3><span>${pkr(p.price)}</span></a>`).join('');
  const chat = deskaiRespond('Which products are running low on stock?');
  $('#chatDemo').innerHTML = `<div class="q">Which products are running low on stock?</div><div class="a">${esc(chat.text)}${chat.items.slice(0, 3).map(x => `<div><span>${esc(x.label)}</span><b>${esc(x.value)}</b></div>`).join('')}</div><small>Prototype mode — responses are simulated using demo business data.</small>`;
})();
