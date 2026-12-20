/* Dependency-free SVG charts. barChart: vertical (optionally stacked) bars; hBarChart: horizontal bars. */
function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
const short = v => v >= 1e6 ? (v / 1e6).toFixed(1).replace('.0', '') + 'M' : v >= 1e3 ? (v / 1e3).toFixed(v % 1e3 ? 1 : 0).replace('.0', '') + 'k' : String(v);
function barChart({ data, series, stacked = false, height = 300, money = false, label = 'Bar chart' }) {
  const W = 720, H = height, L = 48, R = 10, T = 14, B = 64, iw = W - L - R, ih = H - T - B;
  const totals = data.map(d => stacked ? d.values.reduce((a, b) => a + b, 0) : Math.max(...d.values)), max = niceMax(Math.max(...totals, 1)), band = iw / Math.max(data.length, 1);
  const bw = stacked ? Math.min(34, band * .7) : Math.min(24, band * .8 / series.length), y = v => T + ih - (v / max) * ih;
  let g = ''; for (let i = 0; i <= 4; i++) { const v = max * i / 4, yy = y(v); g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="currentColor" opacity=".12"/><text x="${L - 6}" y="${yy + 4}" text-anchor="end" font-size="11" fill="#5E5E58">${short(Math.round(v))}</text>`; }
  const step = Math.ceil(data.length / 12); let bars = '';
  data.forEach((d, i) => { const cx = L + band * i + band / 2; let acc = 0;
    d.values.forEach((v, k) => { const h = (v / max) * ih; if (stacked) { bars += `<rect x="${cx - bw / 2}" y="${y(acc + v)}" width="${bw}" height="${h}" fill="${series[k].color}"><title>${esc(d.label)} · ${esc(series[k].name)}: ${money ? pkr(v) : v}</title></rect>`; acc += v; } else { const x = cx - (bw * series.length) / 2 + k * bw; bars += `<rect x="${x}" y="${y(v)}" width="${bw - 2}" height="${h}" fill="${series[k].color}"><title>${esc(d.label)} · ${esc(series[k].name)}: ${money ? pkr(v) : v}</title></rect>`; } });
    if (i % step === 0) bars += `<text x="${cx}" y="${H - B + 16}" text-anchor="${data.length > 8 ? 'end' : 'middle'}" font-size="11" fill="#5E5E58" ${data.length > 8 ? `transform="rotate(-35 ${cx} ${H - B + 16})"` : ''}>${esc(d.label)}</text>`; });
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${g}${bars}</svg></div><div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;
}
function hBarChart({ data, color = '#A3261C', money = true, label = 'Bar chart' }) {
  const W = 720, rowH = 36, L = 130, R = 90, H = data.length * rowH + 16, max = Math.max(...data.map(d => d.value), 1), iw = W - L - R;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${data.map((d, i) => { const y = 8 + i * rowH, w = (d.value / max) * iw; return `<text x="${L - 8}" y="${y + 20}" text-anchor="end" font-size="12" fill="#5E5E58">${esc(d.label)}</text><rect x="${L}" y="${y + 6}" width="${w}" height="20" fill="${color}"><title>${esc(d.label)}: ${money ? pkr(d.value) : d.value}</title></rect><text x="${L + w + 8}" y="${y + 21}" font-size="12" fill="currentColor">${money ? pkr(d.value) : d.value}</text>`; }).join('')}</svg></div>`;
}
