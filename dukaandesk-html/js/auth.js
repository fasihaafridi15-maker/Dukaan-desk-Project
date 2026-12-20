/* Sign in / register (PROTOTYPE: browser-only, no real security). Phase 2: replace with Express + JWT/session endpoints. */
(function () {
  document.documentElement.dataset.theme = localStorage.getItem('dd:theme') || 'light';
  gradientAscii($('#ascii'), { cell: 12, interactive: false });
  $('#tiles').innerHTML = ['cl3', 'ft4', 'ac3'].map(id => img(prod(id).image, prod(id).name)).join('');
  const form = $('#form'), isRegister = !!$('#owner'), valid = e => /^\S+@\S+\.\S+$/.test(e.trim());
  const setErr = errs => { $$('.err', form).forEach(e => e.textContent = ''); $$('input', form).forEach(i => { i.removeAttribute('aria-invalid'); i.removeAttribute('aria-describedby'); }); Object.entries(errs).forEach(([k, m]) => { const el = $('#' + k + '-e'); if (el) { el.textContent = m; $('#' + k).setAttribute('aria-invalid', 'true'); $('#' + k).setAttribute('aria-describedby', k + '-e'); } }); const f = Object.keys(errs).find(k => $('#' + k)); if (f) $('#' + f).focus(); };
  const accounts = () => { try { return JSON.parse(localStorage.getItem('dd:accounts')) || []; } catch { return []; } };
  const next = () => { try { return sessionStorage.getItem('dd:next') || 'admin.html'; } catch { return 'admin.html'; } };
  if (session()) location.replace('admin.html');
  $$('.tg, #toggle').forEach(b => b.onclick = () => { const i = $('#' + (b.dataset.for || 'password')), show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.textContent = show ? 'Hide' : 'Show'; b.setAttribute('aria-pressed', show); b.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); });
  if (!isRegister) {
    $('#demo').onclick = () => { $('#email').value = DEMO.email; $('#password').value = DEMO.password; setErr({}); $('#formErr').hidden = true; };
    $('#forgot').onclick = () => { const m = modal('Reset your password', `<div class="form"><p>Enter your email and we will show how recovery works.</p><label class="field" for="fe">Email<input id="fe" type="email" value="${esc($('#email').value)}"></label></div>`, [{ label: 'Close', cls: 'btn--ghost' }, { label: 'Send reset link', cls: 'btn--blue', onClick: el => { const v = $('#fe', el).value; if (!valid(v)) { showErr(el, 'Enter a valid email.'); return false; } $('.mbody', el).innerHTML = `<p>If an account exists for <strong>${esc(v)}</strong>, a reset link would be sent. In this prototype no email is actually sent.</p>`; $('.modal-actions .btn--blue', el).remove(); return false; } }]); };
    form.onsubmit = e => { e.preventDefault(); const errs = {}; if (!valid($('#email').value)) errs.email = 'Enter a valid email address.'; if (!$('#password').value) errs.password = 'Enter your password.'; setErr(errs); $('#formErr').hidden = true; if (Object.keys(errs).length) return;
      const em = $('#email').value.trim().toLowerCase(), pw = $('#password').value; let owner;
      if (em === DEMO.email) { if (pw !== DEMO.password) return fail('Incorrect password. The demo password is demo1234.'); owner = DEMO.owner; }
      else { const a = accounts().find(x => x.email === em); if (!a) return fail('No account found for this email. Register, or use the demo account.'); owner = a.owner; }
      setSession({ email: em, owner, remember: $('#remember').checked }); location.href = next(); };
    const fail = m => { const b = $('#formErr'); b.textContent = m; b.hidden = false; };
  } else {
    form.onsubmit = e => { e.preventDefault(); const v = k => $('#' + k).value, errs = {};
      if (v('owner').trim().length < 3) errs.owner = 'Enter your full name.'; if (v('shop').trim().length < 3) errs.shop = 'Enter your shop name.'; if (!valid(v('email'))) errs.email = 'Enter a valid email address.';
      if (v('password').length < 8 || !/\d/.test(v('password'))) errs.password = 'Use at least 8 characters including a number.'; if (!v('confirm')) errs.confirm = 'Confirm your password.'; else if (v('confirm') !== v('password')) errs.confirm = 'Passwords do not match.';
      setErr(errs); if (Object.keys(errs).length) return; const em = v('email').trim().toLowerCase(), list = accounts();
      if (em === DEMO.email || list.some(a => a.email === em)) return setErr({ email: 'An account with this email already exists. Sign in instead.' });
      list.push({ email: em, owner: v('owner').trim(), shop: v('shop').trim() }); localStorage.setItem('dd:accounts', JSON.stringify(list));
      Object.assign(DB.shop, { name: v('shop').trim(), owner: v('owner').trim(), email: em }); save(); setSession({ email: em, owner: v('owner').trim() }); location.href = 'admin.html'; };
  }
})();
