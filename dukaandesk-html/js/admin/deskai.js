/* DeskAI chat UI. Talks only to deskaiAsk() (js/deskai/engine.js) so a backend AI can replace the simulation without touching this file. */
(function () {
  const load = () => { try { return JSON.parse(localStorage.getItem('dd:chats')) || []; } catch { return []; } };
  let chats = load(), cur = null, busy = false;
  const persist = () => { try { localStorage.setItem('dd:chats', JSON.stringify(chats.slice(0, 30))); } catch { } };
  const answer = m => `<div class="msg ai"><p>${esc(m.text)}</p>${m.figures ? `<div class="figs">${m.figures.map(f => `<div><b>${esc(f.value)}</b><span>${esc(f.label)}</span></div>`).join('')}</div>` : ''}${m.items?.length ? `<ul class="rows">${m.items.map(x => `<li><span>${esc(x.label)}</span><strong>${esc(x.value)}</strong></li>`).join('')}</ul>` : ''}${m.alert ? `<p class="alert" role="note"><strong>Heads up: </strong>${esc(m.alert)}</p>` : ''}${m.tip ? `<p><strong>Next step: </strong>${esc(m.tip)}</p>` : ''}${m.next?.length ? `<div class="follow">${m.next.map(n => `<button class="chip" data-ask="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}</div>`;
  const paint = () => {
    const chat = chats.find(c => c.id === cur);
    $('#hist').innerHTML = `<button class="btn btn--blue btn--sm" id="newChat">New chat</button>${chats.length ? chats.map(c => `<div class="h${c.id === cur ? ' on' : ''}"><button data-open="${c.id}">${esc(c.title)}</button><button class="x" data-del="${c.id}" aria-label="Delete conversation ${esc(c.title)}">✕</button></div>`).join('') : '<p class="note">Your conversations will appear here.</p>'}`;
    $('#clearBtn').hidden = !chat;
    $('#feed').innerHTML = (!chat ? `<div class="dai-welcome"><h2>Good to see you, ${esc(DB.shop.owner.split(' ')[0])}.</h2><p>I can read your sales, stock, orders, expenses and customers, then tell you what needs attention. Pick a question or ask your own.</p><div class="dai-sug">${DESKAI_SUGGESTIONS.map(s => `<button class="chip" data-ask="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>` : chat.messages.map(m => m.role === 'user' ? `<div class="msg user">${esc(m.text)}</div>` : answer(m)).join('')) + (busy ? '<div class="msg ai" role="status" aria-label="DeskAI is typing"><span class="dots"><i></i><i></i><i></i></span></div>' : '');
    $('#feed').scrollTop = $('#feed').scrollHeight; $('#send').disabled = busy;
  };
  const send = async q => {
    q = q.trim(); if (!q || busy) return; if (!cur) { cur = 'c' + Date.now(); chats.unshift({ id: cur, title: q.length > 34 ? q.slice(0, 34) + '…' : q, messages: [] }); }
    const chat = chats.find(c => c.id === cur); chat.messages.push({ role: 'user', text: q }); $('#input').value = ''; busy = true; $('#histBox').classList.remove('open'); persist(); paint();
    try { chat.messages.push({ role: 'ai', ...(await deskaiAsk(q)) }); } catch { chat.messages.push({ role: 'ai', text: 'Something went wrong while reading your shop data. Please try again.' }); }
    busy = false; persist(); if (Admin.route() === 'deskai') paint();
  };
  Admin.views.deskai = function () {
    Admin.main.innerHTML = `<div class="dai"><aside class="dai-hist" id="histBox" aria-label="Conversation history"><div id="hist" style="display:flex;flex-direction:column;gap:8px"></div></aside><section class="dai-main"><header class="dai-top"><div><h1>DeskAI</h1><p class="dai-note">${DESKAI_PROTOTYPE_NOTE}</p></div><div class="row"><button class="btn btn--ghost btn--sm histbtn" id="histBtn" aria-expanded="false">History</button><button class="btn btn--ghost btn--sm" id="clearBtn" hidden>Clear conversation</button></div></header><div class="dai-feed" id="feed" aria-live="polite"></div>
      <div class="dai-quick" aria-label="Quick prompts">${DESKAI_QUICK.map(s => `<button class="chip" data-ask="${esc(s)}">${esc(s.replace(/\.$/, ''))}</button>`).join('')}</div><form class="dai-in" id="form"><textarea id="input" rows="1" aria-label="Message DeskAI" placeholder="Ask about your shop… (Enter to send, Shift+Enter for a new line)"></textarea><button class="btn btn--blue" id="send">Send</button></form></section></div>`;
    paint(); const m = Admin.main;
    $('#form').onsubmit = e => { e.preventDefault(); send($('#input').value); }; $('#input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send($('#input').value); } };
    $('#histBtn').onclick = () => { const o = $('#histBox').classList.toggle('open'); $('#histBtn').setAttribute('aria-expanded', o); };
    $('#clearBtn').onclick = () => confirmBox('Clear this conversation?', 'The messages in this chat will be removed. This cannot be undone.', 'Clear', () => { chats = chats.filter(c => c.id !== cur); cur = null; persist(); paint(); });
    m.onclick = e => { const a = e.target.closest('[data-ask]'); if (a) return send(a.dataset.ask); const o = e.target.closest('[data-open]'); if (o) { cur = o.dataset.open; $('#histBox').classList.remove('open'); return paint(); } const d = e.target.closest('[data-del]'); if (d) { chats = chats.filter(c => c.id !== d.dataset.del); if (cur === d.dataset.del) cur = null; persist(); return paint(); } if (e.target.id === 'newChat') { cur = null; $('#histBox').classList.remove('open'); paint(); } };
  };
})();
