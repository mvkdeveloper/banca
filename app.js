(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const ls = {
    get(k, d) { try { const v = localStorage.getItem('bp_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('bp_' + k, JSON.stringify(v)); } catch {} }
  };
  const num = id => { const v = parseFloat($(id).value); return Number.isFinite(v) ? v : 0; };
  const nf = (v, min, max) => v.toLocaleString('pt-BR', { minimumFractionDigits: min, maximumFractionDigits: max });
  const brl = v => (v < 0 ? '-' : '') + 'R$' + nf(Math.abs(v), 2, 2);
  const brlCompact = v => Math.abs(v) >= 1e6 ? (v < 0 ? '-' : '') + 'R$' + nf(Math.abs(v) / 1e6, 2, 2) + ' mi' : brl(v);
  const brlT = v => Math.abs(v) >= 1e6 ? brlCompact(v) : Math.abs(v) >= 1e5 ? (v < 0 ? '-' : '') + 'R$' + nf(Math.abs(v) / 1e3, 0, 0) + ' mil' : brl(v);
  const pct = v => (v >= 0 ? '+' : '') + nf(v, 1, 1) + '%';

  let S = { config: { bancaInicial: 50, metaDiaria: 50, stopLoss: 60, diaAtual: 1 }, dias: {} };
  let chart = null;
  let saveTimer = null;

  const dia = () => Math.min(30, Math.max(1, Math.trunc(S.config.diaAtual) || 1));
  const fechouDe = d => { const f = S.dias[d]; return f && f.fechou != null ? Number(f.fechou) : null; };

  /* ---------- cálculos ---------- */
  function projecao() {
    const m = num('iMeta') / 100, s = num('iStop') / 100;
    let b = num('iInicial'); const out = [];
    // a projeção parte do que você realmente fechou: depois de um dia fechado, o dia seguinte começa nesse valor
    for (let d = 1; d <= 30; d++) { const fim = b * (1 + m); out.push({ dia: d, ini: b, fim, stop: b * s }); const real = fechouDe(d); b = real != null ? real : fim; }
    return out;
  }
  function fechados() {
    const m = num('iMeta') / 100, out = [];
    for (let d = 1; d <= 30; d++) {
      const fim = fechouDe(d); if (fim == null) continue;
      const base = d === 1 ? num('iInicial') : fechouDe(d - 1);
      const lucro = base == null ? null : fim - base;
      out.push({ dia: d, fim, base, lucro, pct: base ? (lucro / base) * 100 : null, naMeta: base != null && fim >= base * (1 + m) });
    }
    return out;
  }
  function baseDoDia(d, rows) {
    if (d === 1) return { valor: num('iInicial'), real: true };
    const ant = fechouDe(d - 1);
    return ant != null ? { valor: ant, real: true } : { valor: rows[d - 1].ini, real: false };
  }
  function estado(r) { return r.lucro == null ? 'pend' : r.lucro < 0 ? 'loss' : r.naMeta ? 'hit' : 'lowc'; }

  /* ---------- renderização ---------- */
  function render() {
    const rows = projecao(), fech = fechados();
    renderStats(rows, fech); renderHoje(rows, fech); renderCal(fech);
    renderTabela(rows); renderChart(rows, fech); renderPerf(fech);
  }

  function renderStats(rows, fech) {
    const ini = num('iInicial'), m = num('iMeta') / 100;
    const ult = fech.length ? fech[fech.length - 1] : null;
    const atual = ult ? ult.fim : ini, lucro = atual - ini, p = ini ? (lucro / ini) * 100 : 0;
    $('sBanca').textContent = brlCompact(atual);
    $('sBancaS').textContent = ult ? `real, fechou o dia ${ult.dia}` : 'banca inicial';
    const l = $('sLucro'); l.textContent = brlCompact(lucro); l.className = 'v ' + (lucro > 0 ? 'pos' : lucro < 0 ? 'neg' : '');
    $('sLucroS').textContent = `${pct(p)} vs banca inicial`;
    $('sMeta30').textContent = brlCompact(rows[29].fim);
  }

  function renderHoje(rows, fech) {
    const d = dia(), b = baseDoDia(d, rows), m = num('iMeta') / 100, s = num('iStop') / 100, ent = ls.get('entrada', 10);
    $('dNum').textContent = d;
    $('kIni').textContent = brl(b.valor);
    $('kMeta').textContent = brl(b.valor * (1 + m));
    $('kLucro').textContent = '+' + brl(b.valor * m);
    $('kStop').textContent = brl(b.valor * (1 - s));
    $('kEntL').textContent = ent > 0 ? `Entrada de ${nf(ent, 0, 1)}%` : 'Entrada';
    $('kEnt').textContent = ent > 0 ? brl(b.valor * ent / 100) : '—';
    $('kPerdas').textContent = ent > 0 && s > 0 ? Math.floor(s * 100 / ent) : '—';
    const f = fechouDe(d), note = $('hojeNote');
    if (f != null) { const dif = f - b.valor; note.textContent = `Fechado em ${brl(f)} (${dif >= 0 ? '+' : ''}${brl(dif)}).`; }
    else if (ent > 25) note.textContent = 'Arriscar mais de 25% por entrada esgota a banca em poucas perdas.';
    else note.textContent = b.real ? 'Base: fechamento do dia anterior.' : 'Base projetada: o dia anterior ainda não foi fechado.';
    const inp = $('iFechou'); if (document.activeElement !== inp) inp.value = f != null ? f : '';
    $('btnFechar').textContent = f != null ? 'Atualizar dia' : 'Fechar dia';
  }

  function renderCal(fech) {
    const d = dia(); let h = '';
    for (let i = 1; i <= 30; i++) {
      const r = fech.find(x => x.dia === i); const cls = r ? estado(r) : '';
      const tip = r ? `Dia ${i}: ${brl(r.fim)}${r.pct != null ? ' (' + pct(r.pct) + ')' : ''}` : `Dia ${i}`;
      h += `<button type="button" data-dia="${i}" class="${cls} ${i === d ? 'sel' : ''}" title="${tip}" aria-label="${tip}">${i}</button>`;
    }
    $('cal').innerHTML = h;
  }

  function renderTabela(rows) {
    const d = dia();
    $('tNote').textContent = `Meta de ${nf(num('iMeta'), 0, 1)}% ao dia, stop de ${nf(num('iStop'), 0, 1)}% da banca do dia.`;
    $('tbody').innerHTML = rows.map(r => {
      const f = fechouDe(r.dia); let real = '<span style="color:var(--t3)">—</span>';
      if (f != null) {
        const base = r.dia === 1 ? num('iInicial') : fechouDe(r.dia - 1);
        const c = base != null && f < base ? 'neg' : f >= r.fim ? 'pos' : 'low';
        real = `<span class="${c}">${brl(f)}</span><button class="undo" type="button" data-undo="${r.dia}" aria-label="Desfazer dia ${r.dia}" title="Desfazer fechamento">×</button>`;
      }
      return `<tr data-dia="${r.dia}" class="${r.dia === d ? 'cur' : ''}"><td>${r.dia}</td><td>${brlT(r.ini)}</td><td class="fim">${brlT(r.fim)}</td><td>${brlT(r.stop)}</td><td>${real}</td></tr>`;
    }).join('');
    const cur = $('tbody').querySelector('tr.cur');
    if (cur && $('paneTabela').scrollHeight > $('paneTabela').clientHeight) {
      const p = $('paneTabela'), top = cur.offsetTop, bottom = top + cur.offsetHeight;
      if (top < p.scrollTop + 40 || bottom > p.scrollTop + p.clientHeight) p.scrollTop = Math.max(0, top - 80);
    }
  }

  const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const eixo = v => {
    if (v >= 1e6) return nf(v / 1e6, 0, 1) + ' mi';
    if (v >= 1e3) return nf(v / 1e3, 0, 1) + ' mil';
    return nf(v, 0, 2);
  };
  let horizonte = 7;   // quantos dias à frente do último fechamento aparecem no gráfico
  document.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => {
    horizonte = Number(b.dataset.h);
    document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    render();
  }));
  // rótulo com o valor do último dia fechado, desenhado ao lado do ponto
  const rotuloUltimo = {
    id: 'rotuloUltimo',
    afterDatasetsDraw(ch) {
      const info = ch.$info; if (!info || info.ult == null) return;
      const pt = ch.getDatasetMeta(1).data[info.ult - 1]; if (!pt) return;
      const { ctx, chartArea: a } = ch, txt = brl(info.valor);
      ctx.save(); ctx.font = "700 15px 'Barlow Condensed', sans-serif";
      const w = ctx.measureText(txt).width + 16, h = 24;
      let x = pt.x - w / 2; x = Math.min(Math.max(x, a.left), a.right - w);
      const y = Math.max(a.top, pt.y - 14 - h);
      ctx.fillStyle = info.cor; ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill();
      ctx.fillStyle = '#04140a'; ctx.textBaseline = 'middle'; ctx.fillText(txt, x + 8, y + h / 2 + 1);
      ctx.restore();
    }
  };
  function renderChart(rows, fech) {
    if (typeof Chart === 'undefined') return;
    const acc = cssVar('--g'), gold = cssVar('--gold'), neg = cssVar('--neg'), t3 = cssVar('--t3'), line = cssVar('--line');
    const ult = fech.length ? fech[fech.length - 1] : null, ultDia = ult ? ult.dia : 0;
    const h = horizonte === 30 ? 30 : Math.min(30, Math.max(6, ultDia + 4));
    const labels = rows.slice(0, h).map(r => 'D' + r.dia);
    const real = Array(h).fill(null), cores = Array(h).fill(acc);
    fech.forEach(f => { if (f.dia <= h) { real[f.dia - 1] = f.fim; cores[f.dia - 1] = f.lucro != null && f.lucro < 0 ? neg : f.naMeta ? acc : gold; } });
    // meta projetada: sai do último fechamento real e segue só daí para frente
    const proj = Array(h).fill(null);
    if (ult) proj[ultDia - 1] = ult.fim;
    for (let d = ultDia + 1; d <= h; d++) proj[d - 1] = +rows[d - 1].fim.toFixed(2);
    const valores = real.concat(proj).filter(v => v != null && v > 0);
    const log = horizonte === 30 && num('iInicial') > 0 && valores.length > 0 && Math.max(...valores) / Math.min(...valores) > 6;
    const ds = [
      { label: 'Meta projetada', data: proj, borderColor: gold, borderDash: [6, 5], borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, pointHoverBackgroundColor: gold, tension: .25, order: 2 },
      { label: 'Real', data: real, borderColor: acc, borderWidth: 3.5, spanGaps: true, tension: .25, order: 1, fill: 'start',
        backgroundColor(ctx) {
          const a = ctx.chart.chartArea; if (!a) return 'transparent';
          const g = ctx.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
          g.addColorStop(0, 'rgba(25,227,122,.30)'); g.addColorStop(1, 'rgba(25,227,122,0)'); return g;
        },
        pointRadius: 6, pointHoverRadius: 8, pointBackgroundColor: cores, pointBorderColor: '#06090b', pointBorderWidth: 3, pointHoverBorderWidth: 3 }
    ];
    const ticks = { color: t3, font: { family: "'Barlow'", size: 13 } };
    const yTicks = { ...ticks, maxTicksLimit: 6, callback(v) {
      if (log) { const e = Math.pow(10, Math.floor(Math.log10(v))), m = Math.round(v / e); if (![1, 2, 5].includes(m)) return ''; }
      return eixo(v);
    } };
    const cur = ult ? (ult.lucro != null && ult.lucro < 0 ? neg : ult.naMeta ? acc : gold) : acc;
    const info = { ult: ult && ultDia <= h ? ultDia : null, valor: ult ? ult.fim : 0, cor: cur };
    const tip = {
      backgroundColor: '#0b1210', borderColor: 'rgba(255,255,255,.18)', borderWidth: 1, padding: 12, cornerRadius: 10, displayColors: false,
      titleFont: { family: "'Barlow Condensed'", size: 16, weight: '700' }, bodyFont: { family: "'Barlow'", size: 14 }, titleColor: '#f2f6f4', bodyColor: '#a9b5b0',
      callbacks: {
        title: items => 'Dia ' + (items[0].dataIndex + 1),
        label(c) {
          if (c.raw == null) return null;
          if (c.datasetIndex === 1) { const f = fech.find(x => x.dia === c.dataIndex + 1); return `Fechou em ${brl(c.raw)}` + (f && f.pct != null ? ` (${pct(f.pct)})` : ''); }
          return c.dataIndex + 1 === ultDia ? null : `Meta: ${brl(c.raw)}`;
        }
      }
    };
    if (!chart) {
      chart = new Chart($('grafico'), {
        type: 'line', data: { labels, datasets: ds }, plugins: [rotuloUltimo],
        options: {
          responsive: true, maintainAspectRatio: false, animation: { duration: 250 }, layout: { padding: { top: 28, right: 12 } },
          interaction: { mode: 'index', intersect: false },
          plugins: { legend: { display: false }, tooltip: tip },
          scales: { x: { ticks: { ...ticks, maxTicksLimit: 12 }, grid: { display: false }, border: { color: line } }, y: { type: log ? 'logarithmic' : 'linear', ticks: yTicks, grid: { color: line }, border: { display: false }, grace: '8%' } }
        }
      });
    } else {
      chart.data.labels = labels; chart.data.datasets = ds; chart.options.plugins.tooltip = tip;
      const y = chart.options.scales.y; y.type = log ? 'logarithmic' : 'linear'; y.ticks = yTicks; y.grid.color = line;
      chart.options.scales.x.ticks.color = t3; chart.options.scales.x.border.color = line;
    }
    chart.$info = info;
    chart.update('none');
  }

  function renderPerf(fech) {
    const r = fech.filter(x => x.lucro != null), box = $('perfRows'), bars = $('bars');
    if (!r.length) { box.innerHTML = '<p class="empty">Feche o primeiro dia para ver o desempenho.</p>'; bars.innerHTML = ''; return; }
    const na = r.filter(x => x.naMeta).length;
    const bom = r.reduce((a, x) => x.pct > a.pct ? x : a), ruim = r.reduce((a, x) => x.pct < a.pct ? x : a);
    let pico = num('iInicial'), dd = 0; r.forEach(x => { pico = Math.max(pico, x.fim); if (pico > 0) dd = Math.max(dd, (pico - x.fim) / pico * 100); });
    let seq = 0; for (let i = r.length - 1; i >= 0 && r[i].lucro >= 0; i--) seq++;
    const row = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
    box.innerHTML = row('Dias fechados', `${fech.length} de 30`) + row('Bateu a meta', `${na} de ${r.length} (${Math.round(na / r.length * 100)}%)`) +
      row('Melhor dia', `${bom.dia}, ${pct(bom.pct)}`) + row('Pior dia', `${ruim.dia}, ${pct(ruim.pct)}`) +
      row('Maior queda', dd ? '-' + nf(dd, 1, 1) + '%' : '0%') + row('Sequência', seq ? `${seq} ${seq === 1 ? 'dia' : 'dias'} sem perda` : 'em perda');
    const max = Math.max(...r.map(x => Math.abs(x.lucro)), 0.01), by = {}; r.forEach(x => by[x.dia] = x);
    let h = ''; for (let i = 1; i <= 30; i++) {
      const x = by[i]; if (!x) { h += '<div class="bar"></div>'; continue; }
      const hh = Math.max(2, Math.abs(x.lucro) / max * 50);
      h += `<div class="bar" title="Dia ${i}: ${brl(x.lucro)}"><i class="${x.lucro >= 0 ? 'p' : 'n'}" style="height:${hh}%"></i></div>`;
    }
    bars.innerHTML = h;
  }

  /* ---------- ações ---------- */
  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; $('toasts').appendChild(t);
    setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 4500);
  }
  /* Site publicado (Vercel): o servidor não grava arquivo, então os dados ficam neste navegador (localStorage).
     No computador (localhost) continua tudo no servidor, que a extensão lê. */
  const SO_NAVEGADOR = !/^(localhost|127\.0\.0\.1|\[::1\]|(10|192\.168)\.[\d.]+|172\.(1[6-9]|2\d|3[01])\.[\d.]+)$/.test(location.hostname);
  const CHAVE = 'bp_dados';
  const padrao = () => ({ config: { bancaInicial: 50, metaDiaria: 50, stopLoss: 60, diaAtual: 1 }, dias: {}, atualizadoEm: null });
  const numOr = (v, f) => { const x = Number(v); return Number.isFinite(x) ? x : f; };
  function apiLocal(method, url, body) {
    let data; try { data = JSON.parse(localStorage.getItem(CHAVE)); } catch { data = null; }
    if (!data || !data.config) data = padrao();
    data.dias = data.dias || {};
    const salvar = () => { data.atualizadoEm = new Date().toISOString(); localStorage.setItem(CHAVE, JSON.stringify(data)); return { ok: true, data }; };
    const m = url.match(/^\/api\/banca(?:\/(config)|\/dias\/(\d+))?$/);
    if (!m) throw new Error('Erro');
    if (method === 'DELETE' && !m[1] && !m[2]) { data = padrao(); return salvar(); }
    if (m[1] && method === 'PUT') {
      const c = data.config, b = body || {};
      data.config = { bancaInicial: Math.max(0, numOr(b.bancaInicial, c.bancaInicial)), metaDiaria: numOr(b.metaDiaria, c.metaDiaria), stopLoss: Math.max(0, numOr(b.stopLoss, c.stopLoss)), diaAtual: Math.min(30, Math.max(1, Math.trunc(numOr(b.diaAtual, c.diaAtual)))) };
      return salvar();
    }
    if (m[2]) {
      const d = Number(m[2]);
      if (method === 'DELETE') { delete data.dias[String(d)]; return salvar(); }
      if (method === 'PUT') {
        const fechou = Number(body && body.fechou);
        if (!Number.isInteger(d) || d < 1 || d > 30 || !Number.isFinite(fechou) || fechou < 0) throw new Error('Dia ou valor de fechamento inválido.');
        const ini = d === 1 ? data.config.bancaInicial : (data.dias[String(d - 1)] && data.dias[String(d - 1)].fechou != null ? data.dias[String(d - 1)].fechou : null);
        data.dias[String(d)] = { ...(data.dias[String(d)] || {}), fechou: Math.round(fechou * 100) / 100, bancaInicialReal: ini, lucroReal: ini == null ? null : Math.round((fechou - ini) * 100) / 100, atualizadoEm: new Date().toISOString() };
        data.config.diaAtual = d;
        return salvar();
      }
    }
    throw new Error('Erro');
  }
  async function api(method, url, body) {
    if (SO_NAVEGADOR) return apiLocal(method, url, body);
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const out = await r.json().catch(() => ({})); if (!r.ok) throw new Error(out.erro || 'Erro'); return out;
  }
  function saveConfig(now) {
    clearTimeout(saveTimer);
    const run = () => api('PUT', '/api/banca/config', { bancaInicial: num('iInicial'), metaDiaria: num('iMeta'), stopLoss: num('iStop'), diaAtual: dia() }).catch(() => toast('Não foi possível salvar a configuração.'));
    if (now) return run(); saveTimer = setTimeout(run, 400);
  }
  function setDia(d) { S.config.diaAtual = Math.min(30, Math.max(1, d)); $('iFechou').value = ''; render(); saveConfig(); }

  async function fechar() {
    const v = parseFloat($('iFechou').value), d = dia();
    if (!Number.isFinite(v) || v < 0) { toast('Digite quanto a banca fechou.'); $('iFechou').focus(); return; }
    try {
      const out = await api('PUT', '/api/banca/dias/' + d, { fechou: v });
      S = out.data; S.config.diaAtual = Math.min(30, d + 1);
      await saveConfig(true); $('iFechou').value = ''; render(); avisar(d, v);
    } catch (e) { toast('Não foi possível salvar o fechamento.'); }
  }
  function avisar(d, v) {
    const r = fechados().find(x => x.dia === d); if (!r || r.lucro == null) return;
    const stop = num('iStop') / 100;
    if (r.base && v <= r.base * (1 - stop)) toast(`Stop loss atingido no dia ${d} (${pct(r.pct)}). Pare por hoje.`);
    else if (r.naMeta) toast(`Meta do dia ${d} batida: ${brl(r.lucro)} (${pct(r.pct)}). Considere parar por hoje.`);
    else if (r.lucro < 0) toast(`Dia ${d} no negativo: ${brl(r.lucro)} (${pct(r.pct)}).`);
    else toast(`Dia ${d} fechado: ${brl(r.lucro)}, abaixo da meta.`);
  }
  async function desfazer(d) {
    if (!confirm(`Desfazer o fechamento do dia ${d}?`)) return;
    try { const out = await api('DELETE', '/api/banca/dias/' + d); S = out.data; S.config.diaAtual = d; await saveConfig(true); render(); toast(`Dia ${d} reaberto.`); }
    catch { toast('Não foi possível desfazer.'); }
  }
  async function zerar() {
    if (!confirm('Apagar TODOS os fechamentos e voltar a configuração ao padrão? Isso não pode ser desfeito.')) return;
    try { const out = await api('DELETE', '/api/banca'); S = out.data; ['entrada'].forEach(k => localStorage.removeItem('bp_' + k)); preencher(); render(); toast('Dados zerados.'); }
    catch { toast('Não foi possível zerar.'); }
  }
  function aba(nome) {
    document.querySelectorAll('.tabbar button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === nome)));
    $('paneTabela').hidden = nome !== 'tabela'; $('paneDesemp').hidden = nome !== 'desemp';
  }

  function preencher() {
    const c = S.config;
    $('iInicial').value = c.bancaInicial; $('iMeta').value = c.metaDiaria; $('iStop').value = c.stopLoss;
    $('iEntrada').value = ls.get('entrada', 10);
  }

  /* ---------- eventos ---------- */
  ['iInicial', 'iMeta', 'iStop'].forEach(id => $(id).addEventListener('input', () => { render(); saveConfig(); }));
  $('iEntrada').addEventListener('input', () => { ls.set('entrada', num('iEntrada')); render(); });
  $('btnFechar').addEventListener('click', fechar);
  $('iFechou').addEventListener('keydown', e => { if (e.key === 'Enter') fechar(); });
  $('dPrev').addEventListener('click', () => setDia(dia() - 1));
  $('dNext').addEventListener('click', () => setDia(dia() + 1));
  $('cal').addEventListener('click', e => { const b = e.target.closest('[data-dia]'); if (b) setDia(+b.dataset.dia); });
  $('tbody').addEventListener('click', e => {
    const u = e.target.closest('[data-undo]'); if (u) { e.stopPropagation(); desfazer(+u.dataset.undo); return; }
    const tr = e.target.closest('tr'); if (tr) setDia(+tr.dataset.dia);
  });
  document.querySelectorAll('.tabbar button').forEach(b => b.addEventListener('click', () => aba(b.dataset.tab)));
  $('btnZerar').addEventListener('click', zerar);
  const dlg = $('dlg');
  $('btnConfig').addEventListener('click', () => dlg.showModal());
  $('dlgX').addEventListener('click', () => dlg.close());
  $('dlgOk').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  document.addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); $('iFechou').focus(); } });

  async function iniciar() {
    try {
      let d = null;
      if (SO_NAVEGADOR) { try { d = JSON.parse(localStorage.getItem(CHAVE)); } catch { d = null; } }
      if (!d || !d.config) {
        d = await (await fetch('/api/banca')).json();
        if (SO_NAVEGADOR && d && d.config) localStorage.setItem(CHAVE, JSON.stringify(d)); // primeira visita: parte dos dados iniciais do servidor
      }
      if (d && d.config) S = { config: d.config, dias: d.dias || {} };
    } catch { toast('Não foi possível carregar os dados salvos.'); }
    preencher(); render();
    if (typeof Chart === 'undefined') window.addEventListener('load', render);
  }
  iniciar();
})();
