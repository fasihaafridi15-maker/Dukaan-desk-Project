(function () {
  let q = '', cat = 'All';
  const list = () => { const d = [...DB.expenses].filter(x => (cat === 'All' || x.category === cat) && (x.description + x.category).toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.date.localeCompare(a.date));
    $('#list').innerHTML = Admin.table(['Date', 'Category', 'Description', '#Amount', ''], d.map(x => `<tr><td>${fmtDate(x.date)}</td><td>${esc(x.category)}</td><td>${esc(x.description)}</td><td class="num">${pkr(x.amount)}</td><td><div class="row" style="flex-wrap:nowrap"><button class="btn btn--ghost btn--sm" data-e="${x.id}">Edit</button><button class="btn btn--ghost btn--sm" data-x="${x.id}">Delete</button></div></td></tr>`), 'No expenses match.'); };
  Admin.views.expenses = function () {
    const total = DB.expenses.filter(x => x.date.startsWith(MONTH)).reduce((t, x) => t + x.amount, 0);
    Admin.main.innerHTML = Admin.head('Expenses', `This month so far: <strong>${pkr(total)}</strong>`, '<button class="btn btn--blue" id="add">Add expense</button>') + `<div class="bar"><input type="search" id="q" placeholder="Search description" aria-label="Search expenses" value="${esc(q)}"><select id="cat" aria-label="Category">${['All', ...EXP_CATS].map(c => `<option${c === cat ? ' selected' : ''}>${c}</option>`).join('')}</select></div><div id="list"></div>`;
    list(); $('#add').onclick = () => Forms.expense(); $('#q').oninput = e => { q = e.target.value; list(); }; $('#cat').onchange = e => { cat = e.target.value; list(); };
    Admin.main.onclick = e => { const ed = e.target.closest('[data-e]'), d = e.target.closest('[data-x]'); if (ed) Forms.expense(DB.expenses.find(x => x.id === ed.dataset.e)); if (d) { const x = DB.expenses.find(y => y.id === d.dataset.x); confirmBox('Delete expense?', `${x.description} (${pkr(x.amount)}) will be removed.`, 'Delete', () => { DB.expenses = DB.expenses.filter(y => y.id !== x.id); save(); toast('Expense deleted'); Admin.render(); }); } };
  };
})();
