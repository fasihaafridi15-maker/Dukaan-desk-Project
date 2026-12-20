/* Admin shell: auth guard, sidebar, hash router, shared helpers. Views register themselves on Admin.views. */
const Admin = {
  views: {}, main: null,
  nav: [['dashboard', 'Dashboard'], ['products', 'Products'], ['inventory', 'Inventory'], ['orders', 'Orders'], ['sales', 'Sales'], ['expenses', 'Expenses'], ['customers', 'Customers'], ['suppliers', 'Suppliers'], ['reports', 'Reports'], ['deskai', 'DeskAI'], ['settings', 'Settings']],
  route() { const r = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?')[0]; return this.views[r] ? r : 'dashboard'; },
  badge(k) { return k === 'orders' ? DB.orders.filter(o => o.status === 'Pending').length : k === 'inventory' ? lowStock().length : 0; },
  theme(t) { document.documentElement.dataset.theme = t; localStorage.setItem('dd:theme', t); const b = $('#themeBtn'); if (b) b.textContent = t === 'dark' ? 'Light mode' : 'Dark mode'; },
  shell() {
    $('#app').innerHTML = `<div class="ad"><header class="ad-top"><a href="#/dashboard" class="logo">Dukaan<i>Desk</i></a><button class="ad-menu" id="menuBtn" aria-expanded="false" aria-controls="adNav">Menu</button></header><div class="ad-scrim" id="scrim"></div>
      <nav id="adNav" class="ad-side" aria-label="Workspace"><a href="#/dashboard" class="logo">Dukaan<i>Desk</i></a><div class="ad-shop"><strong id="shopLbl"></strong><span id="cityLbl"></span></div><div id="navLinks"></div>
      <div class="ad-foot"><a class="l" href="store.html">View store</a><button class="l" id="themeBtn" type="button"></button><button class="l" id="signOut" type="button">Sign out</button></div></nav><main class="ad-main" id="main" tabindex="-1"></main></div>`;
    this.main = $('#main'); $('#menuBtn').onclick = () => this.menu(!$('#adNav').classList.contains('open')); $('#scrim').onclick = () => this.menu(false); addEventListener('keydown', e => e.key === 'Escape' && this.menu(false));
    $('#themeBtn').onclick = () => this.theme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); $('#signOut').onclick = () => { setSession(null); location.href = 'login.html'; };
  },
  menu(on) { $('#adNav').classList.toggle('open', on); $('#scrim').classList.toggle('on', on); $('#menuBtn').setAttribute('aria-expanded', on); },
  sidebar() { const cur = this.route(); $('#shopLbl').textContent = DB.shop.name; $('#cityLbl').textContent = DB.shop.city; $('#navLinks').innerHTML = this.nav.map(([k, l]) => { const b = this.badge(k); return `<a class="l${k === cur ? ' on' : ''}" href="#/${k}" ${k === cur ? 'aria-current="page"' : ''}>${l}${b ? `<b class="bdg">${b}</b>` : ''}</a>`; }).join(''); },
  render() { const r = this.route(); this.main.onclick = null; this.main.oninput = null; this.main.onchange = null; this.sidebar(); this.views[r](); document.title = `${this.nav.find(n => n[0] === r)[1]} — ${DB.shop.name}`; },
  go(r) { location.hash = '#/' + r; },
  start() {
    if (!session()) { try { sessionStorage.setItem('dd:next', 'admin.html' + location.hash); } catch { } location.replace('login.html'); return; }
    this.shell(); this.theme(localStorage.getItem('dd:theme') || 'light'); addEventListener('hashchange', () => { this.menu(false); this.render(); scrollTo(0, 0); }); this.render();
  },
  head(title, sub, actions = '') { return `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="row">${actions}</div></div>`; },
  table(heads, rows, empty = 'Nothing to show yet.') { return rows.length ? `<div class="panel scroll" style="padding:0"><table class="tbl"><thead><tr>${heads.map(h => `<th${h[0] === '#' ? ' class="num"' : ''}>${h.replace(/^#/, '')}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : `<div class="panel"><p class="empty-row">${empty}</p></div>`; },
  summary(items) { return `<div class="summary-line">${items.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>`; },
};
