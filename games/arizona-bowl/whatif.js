// What-if tab: reads the controls, reruns the simulator in the browser, and draws the result
// next to a base run made with the published settings (same games count and seed).
const SIM = window.nobSim;
const UI = window.nob;
const GAME = window.nobGame;
const TEAMS = GAME.abbr;
const W = {cfg: null, status: 'loading', result: null, base: {}, n: 0, running: false, pending: true, runId: 0, timer: null, error: ''};
const panel = document.querySelector('#whatif');
const ctl = (k) => (panel ? panel.querySelector('[data-wi="' + k + '"]') : null);
const num = (k, fallback) => { const e = ctl(k); const v = e ? Number(e.value) : NaN; return Number.isFinite(v) ? v : fallback; };
const FIELD = ['fd_scores', 'fd_line', 'fd_field', 'fd_drives'];
const ODDS = ['od_status', 'od_board', 'od_spreads', 'od_totals', 'od_team', 'od_margin', 'od_ot'];
const SAVED = ['sc_compare', 'sc_lineup', 'sc_margin', 'sc_total', 'sc_outcomes'];
const DRAWN = ['wi_num', 'wi_status', 'wi_chart', 'wi_box'].concat(FIELD, ODDS, SAVED);
const redraw = () => DRAWN.forEach((n) => dash.draw(n));

function readOpts() {
  const o = SIM.defaults(W.cfg);
  panel.querySelectorAll('[data-wi^="p."]').forEach((e) => {
    const key = e.dataset.wi.slice(2);
    if (!(key in o.out)) return;
    o.out[key] = e.type === 'range' ? Number(e.value) / 100 : e.type === 'checkbox' ? e.checked : e.value === 'plays' ? true : e.value === 'out' ? false : null;
  });
  ['sos', 'coach', 'trim', 'form', 'qbp'].forEach((k) => [0, 1].forEach((i) => { o[k][i] = num(k + '.' + i, o[k][i]); }));
  panel.querySelectorAll('[data-wi^="imp."]').forEach((e) => { const key = e.dataset.wi.slice(4); if (key in o.imp) o.imp[key] = Number(e.value); });
  o.site = num('site', o.site);
  o.swing = num('swing', o.swing);
  o.tempo = num('tempo', o.tempo);
  [0, 1].forEach((t) => ['rushO', 'passO', 'rushD', 'passD'].forEach((k) => { o.tweak[t][k] = num('tw.' + t + '.' + k, 0); }));
  return o;
}

function loadConfig() {
  const d = dash.data('sim_config');
  W.status = d.status;
  if (d.status !== 'ok' || W.cfg || !Array.isArray(d.data)) return;
  const cfg = {};
  d.data.forEach((r) => { cfg[r.key] = typeof r.json === 'string' ? JSON.parse(r.json) : r.json; });
  if (cfg.A && cfg.B && cfg.ASSUME && cfg.FBS && cfg.ENGINE) W.cfg = cfg;
}

function run() {
  if (!W.cfg) return;
  const id = ++W.runId;
  W.pending = false;
  W.running = true;
  W.error = '';
  const n = Math.max(500, Math.min(50000, Math.round(num('sims', 10000))));
  const base = SIM.defaults(W.cfg);
  const opts = readOpts();
  const same = JSON.stringify(base) === JSON.stringify(opts);
  const jobs = [];
  if (!W.base[n]) jobs.push({o: base, done: (r) => { W.base[n] = r; }});
  if (!same) jobs.push({o: opts, done: (r) => { W.result = r; }});
  let acc = null;
  const finish = () => {
    if (same) W.result = W.base[n];
    W.n = n;
    W.running = false;
    redraw();
  };
  const tick = () => {
    if (id !== W.runId) return;
    try {
      if (!acc) {
        if (!jobs.length) { finish(); return; }
        acc = SIM.start(W.cfg, jobs[0].o, n, 2026);
      }
      if (acc.step(1000)) { jobs.shift().done(SIM.summarize(acc)); acc = null; }
    } catch (err) {
      W.running = false;
      W.error = "The simulation couldn't run.";
      redraw();
      return;
    }
    setTimeout(tick, 0);
  };
  redraw();
  tick();
}

function changed(delay) {
  W.runId += 1;
  W.running = false;
  W.pending = true;
  clearTimeout(W.timer);
  W.timer = setTimeout(run, delay);
  dash.draw('wi_status');
}

function ensure() {
  loadConfig();
  if (W.cfg && W.pending && !W.running && !W.timer) changed(0);
}

// share of games on each side of a line, pushes left out
function twoWay(n, side) {
  let a = 0; let b = 0;
  for (let i = 0; i < n; i++) { const v = side(i); if (v > 0) a += 1; else if (v < 0) b += 1; }
  return a + b ? [a / (a + b), b / (a + b)] : [0, 0];
}
const share = (arr, test) => { let c = 0; for (let i = 0; i < arr.length; i++) if (test(arr[i])) c += 1; return 100 * c / arr.length; };
const signed = (v, places) => (v > 0 ? '+' : '') + v.toFixed(places);

dash.draw('wi_num', (el) => {
  ensure();
  const r = W.result;
  const b = W.base[W.n];
  if (el.dataset.sk) el.classList.toggle('dash-skeleton', !r);
  el.style.opacity = W.running || W.pending ? '0.45' : '';
  if (!r || !b) { el.textContent = '—'; return; }
  const line = num('spread', GAME.line);
  const total = num('total', GAME.total);
  const out = {
    win: () => r.win.toFixed(1) + '%', win_base: () => b.win.toFixed(1) + '%', win_delta: () => signed(r.win - b.win, 1),
    margin: () => signed(r.marginMean, 1), margin_base: () => signed(b.marginMean, 1), margin_delta: () => signed(r.marginMean - b.marginMean, 1),
    total: () => r.totalMean.toFixed(1), total_base: () => b.totalMean.toFixed(1), total_delta: () => signed(r.totalMean - b.totalMean, 1),
    ul: () => r.aPts.toFixed(1), jsu: () => r.bPts.toFixed(1), ul_base: () => b.aPts.toFixed(1), jsu_base: () => b.bPts.toFixed(1),
    cover_ul: () => (100 * twoWay(r.n, (i) => r.margin[i] + line)[0]).toFixed(1) + '%',
    cover_jsu: () => (100 * twoWay(r.n, (i) => r.margin[i] + line)[1]).toFixed(1) + '%',
    median: () => signed(r.marginMedian, 1),
    cover_mkt_a: () => (100 * twoWay(r.n, (i) => r.margin[i] + GAME.line)[0]).toFixed(1) + '%',
    cover_mkt_b: () => (100 * twoWay(r.n, (i) => r.margin[i] + GAME.line)[1]).toFixed(1) + '%',
    over_mkt: () => (100 * twoWay(r.n, (i) => r.total[i] - GAME.total)[0]).toFixed(1) + '%',
    under_mkt: () => (100 * twoWay(r.n, (i) => r.total[i] - GAME.total)[1]).toFixed(1) + '%',
    over: () => (100 * twoWay(r.n, (i) => r.total[i] - total)[0]).toFixed(1) + '%',
    under: () => (100 * twoWay(r.n, (i) => r.total[i] - total)[1]).toFixed(1) + '%',
  }[el.dataset.k];
  el.textContent = out ? out() : '—';
});

dash.draw('wi_status', (el) => {
  ensure();
  if (W.error) el.textContent = W.error;
  else if (W.status === 'error') el.textContent = "The model inputs couldn't load.";
  else if (!W.cfg) el.textContent = 'Loading';
  else if (W.running || W.pending) el.textContent = 'Running';
  else el.textContent = d3.format(',')(W.n) + ' sims';
});

dash.draw('wi_val', (el) => {
  const e = ctl(el.dataset.of);
  if (!e) { el.textContent = '—'; return; }
  const v = Number(e.value);
  el.textContent = (el.dataset.sign && v > 0 ? '+' : '') + v + (el.dataset.unit || '');
});

function marginBins(r) {
  const rows = [];
  const add = (bin, lo, hi, side, test) => rows.push({bin, lo, hi, side, pct: share(r.margin, test)});
  add('-46 or less', -48, -46, GAME.names[1], (m) => m <= -46);
  for (let lo = -45; lo < 0; lo += 3) { const a = lo; add(a + ' to ' + (a + 2), a, a + 2, GAME.names[1], (m) => m >= a && m <= a + 2); }
  for (let lo = 1; lo < 46; lo += 3) { const a = lo; add('+' + a + ' to +' + (a + 2), a, a + 2, GAME.names[0], (m) => m >= a && m <= a + 2); }
  add('+46 or more', 46, 48, GAME.names[0], (m) => m >= 46);
  return rows;
}

dash.draw('wi_chart', (el) => {
  ensure();
  const r = W.result;
  el.classList.toggle('dash-skeleton', !r);
  if (!r) { el.replaceChildren(); return; }
  const flip = -num('spread', GAME.line);
  UI.marginChart(el, UI.chartFrame(el), marginBins(r), [
    {v: r.marginMedian, t: 'Median ' + signed(r.marginMedian, 1)},
    {v: flip, t: 'Line ' + signed(flip, 1)},
  ]);
});

dash.draw('wi_box', (tb) => {
  ensure();
  const r = W.result;
  if (!r) { tb.replaceChildren(); return; }
  const cell = (text, cls) => { const td = document.createElement('td'); td.className = cls; td.textContent = text; return td; };
  tb.replaceChildren(...[[TEAMS[0], r.a], [TEAMS[1], r.b]].map(([name, t]) => {
    const tr = document.createElement('tr');
    tr.append(cell(name, 'nob-first'), cell(t.pts.toFixed(1), 'nob-r'), cell(t.plays.toFixed(1), 'nob-r'), cell(t.yards.toFixed(0), 'nob-r'),
      cell((t.yards / t.plays).toFixed(2), 'nob-r'), cell(t.rush_yds.toFixed(0), 'nob-r'), cell(t.pass_yds.toFixed(0), 'nob-r'),
      cell(t.sacks.toFixed(1), 'nob-r'), cell(t.to.toFixed(2), 'nob-r'));
    return tr;
  }));
});

if (panel) {
  const onEdit = (ev) => {
    const k = ev.target && ev.target.dataset ? ev.target.dataset.wi : null;
    if (!k) return;
    dash.draw('wi_val');
    if (k === 'spread' || k === 'total') { dash.draw('wi_num'); dash.draw('wi_chart'); return; }
    changed(ev.type === 'input' ? 350 : 0);
    svSync();
  };
  panel.addEventListener('input', onEdit);
  panel.addEventListener('change', onEdit);
  // Reset all puts every control back to the published settings; a card's Reset does only that card
  panel.querySelectorAll('[data-wi-reset], [data-wi-reset-card]').forEach((b) => b.addEventListener('click', () => {
    const scope = b.hasAttribute('data-wi-reset-card') ? (b.closest('.nob-card') || panel) : panel;
    scope.querySelectorAll('[data-wi]').forEach((e) => {
      if (e.type === 'checkbox') e.checked = e.defaultChecked;
      else if (e.tagName === 'SELECT') Array.from(e.options).forEach((opt) => { opt.selected = opt.defaultSelected; });
      else e.value = e.defaultValue;
    });
    dash.draw('wi_val');
    changed(0);
    svSync();
  }));
}

// ---------- Field tab: the most common final scores, and one simulated game drawn play by play ----------
const FD = {forResult: null, scores: [], pick: 0, game: null, refocus: false};

function fieldGame() {
  ensure();
  const r = W.result;
  if (!r) return null;
  if (FD.forResult !== r) { FD.forResult = r; FD.scores = SIM.commonScores(r, 8); FD.pick = 0; FD.game = null; }
  if (!FD.game && FD.scores.length) FD.game = SIM.drivesFrom(r.acc.replay(FD.scores[FD.pick].game).log);
  return FD.game;
}

const clockText = (half, clock) => {
  const inQ = clock > 900 ? clock - 900 : clock;
  const q = half === 1 ? (clock > 900 ? 1 : 2) : (clock > 900 ? 3 : 4);
  const s = Math.max(0, Math.round(inQ));
  return {q, t: Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')};
};
const spot = (team, ytg) => (ytg === 50 ? '50' : ytg > 50 ? TEAMS[team] + ' ' + (100 - ytg) : TEAMS[1 - team] + ' ' + ytg);
const ordinal = (n) => ['', '1st', '2nd', '3rd', '4th'][n] || String(n);
const yardsText = (y) => (Math.abs(y) === 1 ? y + ' yard' : y + ' yards');
const shortResult = (res) => {
  if (res.indexOf('returned') >= 0) return (res.indexOf('INT') === 0 ? 'INT' : 'Fum') + ' TD';
  return {TD: 'TD', FG: 'FG', 'Missed FG': 'Miss', Punt: 'Punt', INT: 'INT', Fumble: 'Fum', Downs: 'Downs', Half: 'Half', End: 'End', Safety: 'Saf'}[res] || res;
};
const playText = (p) => {
  if (p.kind === 2) return 'Interception';
  if (p.kind === 3) return 'Fumble lost after ' + yardsText(p.yards);
  if (p.type === 'sack') return 'Sack, ' + yardsText(p.yards);
  if (p.type === 'scramble') return 'Scramble, ' + yardsText(p.yards);
  if (p.type === 'pass') return p.kind === 1 ? 'Incomplete' : 'Pass complete, ' + yardsText(p.yards);
  return 'Run, ' + yardsText(p.yards);
};
const noteText = (d) => (d.ot ? d.note + ': ' + TEAMS[d.ot[0]] + ' ' + d.ot[1] + ', ' + TEAMS[d.ot[2]] + ' ' + d.ot[3] : d.note + ', ' + TEAMS[d.team]);
const driveYards = (d) => d.start - d.end;
const drivePlays = (d) => d.plays.filter((p) => !p.pen).length;

dash.draw('fd_scores', (el) => {
  const g = fieldGame();
  if (!g) { el.replaceChildren(); el.textContent = '—'; return; }
  el.replaceChildren(...FD.scores.map((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'nob-chip';
    b.setAttribute('aria-pressed', String(i === FD.pick));
    const score = document.createElement('span');
    score.className = 'nob-chip-s';
    score.textContent = s.a >= s.b ? TEAMS[0] + ' ' + s.a + '-' + s.b : TEAMS[1] + ' ' + s.b + '-' + s.a;
    const pct = document.createElement('span');
    pct.className = 'nob-chip-p';
    pct.textContent = s.pct.toFixed(1) + '%';
    b.append(score, pct);
    b.addEventListener('click', () => {
      FD.pick = i;
      FD.game = null;
      FD.refocus = true;
      FIELD.forEach((n) => dash.draw(n));
    });
    return b;
  }));
  if (FD.refocus) { FD.refocus = false; const on = el.querySelector('[aria-pressed="true"]'); if (on) on.focus(); }
});

dash.draw('fd_line', (tb) => {
  const g = fieldGame();
  if (!g) { tb.replaceChildren(); return; }
  const hasOt = g.line[0][4] + g.line[1][4] > 0;
  tb.replaceChildren(...[0, 1].map((t) => {
    const tr = document.createElement('tr');
    const cell = (text, cls) => { const td = document.createElement('td'); td.className = cls; td.textContent = text; tr.append(td); };
    cell(TEAMS[t], 'nob-first');
    for (let q = 0; q < 4; q++) cell(String(g.line[t][q]), 'nob-r');
    cell(hasOt ? String(g.line[t][4]) : '—', 'nob-r nob-dim');
    cell(String(g.score[t]), 'nob-r nob-lead');
    return tr;
  }));
});

dash.draw('fd_drives', (tb) => {
  const g = fieldGame();
  if (!g) { tb.replaceChildren(); return; }
  let n = 0;
  tb.replaceChildren(...g.rows.map((d) => {
    const tr = document.createElement('tr');
    const cell = (text, cls) => { const td = document.createElement('td'); td.className = cls || ''; td.textContent = text; tr.append(td); return td; };
    if (d.note) {
      cell('', '');
      cell(noteText(d), 'nob-first').colSpan = 7;
      cell(d.score ? d.score[0] + '-' + d.score[1] : '', 'nob-r nob-lead');
      return tr;
    }
    n += 1;
    const ct = clockText(d.half, d.clock);
    cell(String(n), 'nob-dim');
    cell(TEAMS[d.team], 'nob-first');
    cell('Q' + ct.q, '');
    cell(ct.t, 'nob-r');
    cell(spot(d.team, d.start), '');
    cell(String(drivePlays(d)), 'nob-r');
    cell(String(driveYards(d)), 'nob-r');
    cell(d.result + (d.kick ? ' (' + d.kick + ')' : ''), '');
    cell(d.score ? d.score[0] + '-' + d.score[1] : '', 'nob-r nob-lead');
    return tr;
  }));
});

dash.draw('fd_field', (el) => {
  const g = fieldGame();
  el.classList.toggle('dash-skeleton', !g);
  if (!g) { el.replaceChildren(); return; }
  const c = UI.chartFrame(el);
  const rows = g.rows;
  const rowH = 20;
  const top = 26;
  const h = top + rows.length * rowH + 6;
  const svg = c.svg(h, 'Drive chart of one simulated game. Each row is a drive and each segment is a play. ' + GAME.names[0] + ' drives left to right.');
  const gl = 56;
  const gr = 40;
  const fx = d3.scaleLinear().domain([-10, 110]).range([gl, c.w - gr]);
  const abs = (team, ytg) => (team === 0 ? 100 - ytg : ytg);
  const bottom = top + rows.length * rowH;
  svg.append('rect').attr('x', fx(0)).attr('y', top - 2).attr('width', fx(100) - fx(0)).attr('height', bottom - top + 4).style('fill', 'var(--color-bg)');
  [[-10, 0], [100, 1]].forEach(([x0, t]) => {
    svg.append('rect').attr('x', fx(x0)).attr('y', top - 2).attr('width', fx(10) - fx(0)).attr('height', bottom - top + 4).attr('opacity', 0.18).style('fill', dash.colors[t]);
    svg.append('text').attr('class', 'nob-tick').attr('x', fx(x0 + 5)).attr('y', 14).attr('text-anchor', 'middle').attr('font-weight', 600).text(TEAMS[t]);
  });
  for (let v = 0; v <= 100; v += 10) {
    svg.append('line').attr('class', v === 0 || v === 100 ? 'nob-axis' : 'nob-grid').attr('x1', fx(v)).attr('x2', fx(v)).attr('y1', top - 2).attr('y2', bottom + 2);
    if (v > 0 && v < 100 && (c.w >= 460 || v % 20 === 10)) svg.append('text').attr('class', 'nob-tick').attr('x', fx(v)).attr('y', 14).attr('text-anchor', 'middle').text(v <= 50 ? v : 100 - v);
  }
  rows.forEach((d, i) => {
    const row = svg.append('g').attr('transform', `translate(0,${top + i * rowH})`);
    if (d.score) row.append('text').attr('class', 'nob-val').attr('x', c.w - 2).attr('y', 14).attr('text-anchor', 'end').attr('font-weight', 700).text(d.score[0] + '-' + d.score[1]);
    if (d.note) {
      row.append('text').attr('class', 'nob-rowlabel').attr('x', fx(50)).attr('y', 14).attr('text-anchor', 'middle').text(noteText(d));
      return;
    }
    const ct = clockText(d.half, d.clock);
    row.append('text').attr('class', 'nob-tick').attr('x', 0).attr('y', 14).text('Q' + ct.q + ' ' + ct.t);
    const col = dash.colors[d.team];
    row.append('circle').attr('cx', fx(abs(d.team, d.start))).attr('cy', 10).attr('r', 2.5).style('fill', col);
    d.plays.forEach((p) => {
      const a = fx(abs(d.team, p.from));
      const b = fx(abs(d.team, p.to));
      const wd = Math.abs(b - a);
      if (p.pen) {
        row.append('line').attr('class', 'nob-penline').attr('x1', a).attr('x2', b).attr('y1', 10).attr('y2', 10);
      } else if (wd < 0.5) {
        row.append('line').attr('x1', a).attr('x2', a).attr('y1', 5).attr('y2', 15).attr('stroke-width', 1.5).attr('opacity', 0.45).style('stroke', col);
      } else if (p.yards < 0) {
        row.append('rect').attr('x', Math.min(a, b)).attr('y', 5.5).attr('width', Math.max(1.5, wd)).attr('height', 9).attr('rx', 1).attr('stroke-width', 1.2).style('fill', 'none').style('stroke', col);
      } else {
        row.append('rect').attr('x', Math.min(a, b)).attr('y', 5).attr('width', Math.max(1.5, wd)).attr('height', 10).attr('rx', 1)
          .attr('opacity', p.type === 'pass' ? 0.5 : 1).attr('stroke-width', 0.6).style('fill', col).style('stroke', 'var(--color-panel)');
      }
      const hit = row.append('rect').attr('class', 'nob-hit').attr('x', Math.min(a, b) - 2).attr('y', 0).attr('width', Math.max(6, wd + 4)).attr('height', rowH).datum(p);
      UI.tipBind(hit, el, c.tip, () => (p.pen
        ? [TEAMS[d.team] + ' · Penalty', p.yards > 0 ? p.yards + ' yards on the defense' : (-p.yards) + ' yards on the offense']
        : [TEAMS[d.team] + ' · ' + ordinal(p.down) + ' & ' + p.dist + ' at ' + spot(d.team, p.from), playText(p)]));
    });
    const dir = d.team === 0 ? 1 : -1;
    const isTd = d.result === 'TD';
    const label = row.append('text').attr('class', 'nob-val').attr('y', 14)
      .attr('x', isTd ? fx(d.team === 0 ? 105 : -5) : fx(abs(d.team, d.end)) + dir * 6)
      .attr('text-anchor', isTd ? 'middle' : dir > 0 ? 'start' : 'end')
      .attr('font-weight', d.score ? 700 : 400).text(shortResult(d.result)).datum(d);
    UI.tipBind(label, el, c.tip, () => [TEAMS[d.team] + ' drive from ' + spot(d.team, d.start), drivePlays(d) + ' plays, ' + yardsText(driveYards(d)),
      d.result + (d.kick ? ' (' + d.kick + ' yards)' : '')]);
  });
});

// ---------- Odds tab: fair prices (no vig) from the current What-if run, as American odds or percent ----------
const OD = {american: true};
const odPanel = document.querySelector('#odds');
const odNum = (k, fallback) => {
  const e = odPanel ? odPanel.querySelector('[data-od="' + k + '"]') : null;
  const v = e && e.value !== '' ? Number(e.value) : NaN;
  return Number.isFinite(v) ? v : fallback;
};
const american = (p) => {
  if (!(p > 0) || !(p < 1)) return '—';
  return p > 0.5 ? '-' + Math.round(100 * p / (1 - p)) : '+' + Math.round(100 * (1 - p) / p);
};
const price = (p) => (OD.american ? american(p) : (100 * p).toFixed(1) + '%');
const lineText = (h) => (h === 0 ? 'PK' : (h > 0 ? '+' : '') + h);
function odRun() { ensure(); return W.result; }
const odCell = (tr, text, cls) => { const td = document.createElement('td'); td.className = cls || ''; td.textContent = text; tr.append(td); return td; };
// a sportsbook-style box: line on the left, price on the right
const odBox = (tr, line, p) => {
  const td = document.createElement('td');
  const box = document.createElement('div');
  box.className = 'nob-odd';
  if (line) { const l = document.createElement('span'); l.className = 'nob-odd-l'; l.textContent = line; box.append(l); }
  const pr = document.createElement('span');
  pr.className = 'nob-odd-p';
  pr.textContent = price(p);
  box.append(pr);
  td.append(box);
  tr.append(td);
};
const ladder = (main, list) => Array.from(new Set(list.concat([main]))).sort((x, y) => x - y);

dash.draw('od_status', (el) => {
  odRun();
  if (W.error) el.textContent = W.error;
  else if (!W.cfg) el.textContent = 'Loading';
  else if (W.running || W.pending || !W.result) el.textContent = 'Running';
  else el.textContent = d3.format(',')(W.n) + ' sims · no vig';
});

dash.draw('od_board', (tb) => {
  const r = odRun();
  if (!r) { tb.replaceChildren(); return; }
  const n = r.n;
  const h = odNum('spread', GAME.line);
  const tot = odNum('total', GAME.total);
  const sp = twoWay(n, (i) => r.margin[i] + h);
  const ou = twoWay(n, (i) => r.total[i] - tot);
  const ml = [r.win / 100, 1 - r.win / 100];
  tb.replaceChildren(...[0, 1].map((t) => {
    const tr = document.createElement('tr');
    const name = odCell(tr, '', 'nob-first');
    const sw = document.createElement('span');
    sw.className = 'nob-sw';
    sw.style.background = dash.colors[t];
    sw.style.margin = '0 8px 0 0';
    name.append(sw, document.createTextNode(TEAMS[t]));
    odBox(tr, lineText(t === 0 ? h : -h), sp[t]);
    odBox(tr, (t === 0 ? 'O ' : 'U ') + tot, ou[t]);
    odBox(tr, '', ml[t]);
    return tr;
  }));
});

dash.draw('od_spreads', (tb) => {
  const r = odRun();
  if (!r) { tb.replaceChildren(); return; }
  const main = odNum('spread', GAME.line);
  tb.replaceChildren(...ladder(main, [-17.5, -14.5, -10.5, -7.5, -6.5, -3.5, -2.5, -1.5, 1.5, 2.5, 3.5, 6.5, 7.5, 10.5, 14.5, 17.5]).map((h) => {
    const p = twoWay(r.n, (i) => r.margin[i] + h);
    const tr = document.createElement('tr');
    if (h === main) tr.className = 'nob-mainrow';
    odCell(tr, TEAMS[0] + ' ' + lineText(h), 'nob-first');
    odCell(tr, price(p[0]), 'nob-r nob-price');
    odCell(tr, TEAMS[1] + ' ' + lineText(-h), '');
    odCell(tr, price(p[1]), 'nob-r nob-price');
    return tr;
  }));
});

dash.draw('od_totals', (tb) => {
  const r = odRun();
  if (!r) { tb.replaceChildren(); return; }
  const main = odNum('total', GAME.total);
  tb.replaceChildren(...ladder(main, [-17, -13, -10, -7, -6, -3, 0, 1, 4, 7, 11, 14].map((d) => GAME.total + d)).map((line) => {
    const p = twoWay(r.n, (i) => r.total[i] - line);
    const tr = document.createElement('tr');
    if (line === main) tr.className = 'nob-mainrow';
    odCell(tr, String(line), 'nob-first');
    odCell(tr, price(p[0]), 'nob-r nob-price');
    odCell(tr, price(p[1]), 'nob-r nob-price');
    return tr;
  }));
});

dash.draw('od_team', (tb) => {
  const r = odRun();
  if (!r) { tb.replaceChildren(); return; }
  const t = Number(tb.dataset.team) || 0;
  const pts = (i) => (t === 0 ? (r.total[i] + r.margin[i]) / 2 : (r.total[i] - r.margin[i]) / 2);
  const mid = Math.round((t === 0 ? r.aPts : r.bPts) / 3.5) * 3.5;
  const lines = [-10.5, -7, -3.5, 0, 3.5, 7, 10.5].map((d) => Math.floor(mid + d) + 0.5).filter((v, i2, arr) => v > 0 && arr.indexOf(v) === i2);
  tb.replaceChildren(...lines.map((line) => {
    const p = twoWay(r.n, (i) => pts(i) - line);
    const tr = document.createElement('tr');
    odCell(tr, String(line), 'nob-first');
    odCell(tr, price(p[0]), 'nob-r nob-price');
    odCell(tr, price(p[1]), 'nob-r nob-price');
    return tr;
  }));
});

dash.draw('od_margin', (tb) => {
  const r = odRun();
  if (!r) { tb.replaceChildren(); return; }
  const bands = [[1, 6, '1-6'], [7, 13, '7-13'], [14, 20, '14-20'], [21, 999, '21+']];
  const p = (sign, lo, hi) => share(r.margin, (m) => m * sign >= lo && m * sign <= hi) / 100;
  tb.replaceChildren(...bands.map(([lo, hi, label]) => {
    const tr = document.createElement('tr');
    odCell(tr, label, 'nob-first');
    odCell(tr, price(p(1, lo, hi)), 'nob-r nob-price');
    odCell(tr, price(p(-1, lo, hi)), 'nob-r nob-price');
    return tr;
  }));
});

dash.draw('od_ot', (tb) => {
  const r = odRun();
  if (!r) { tb.replaceChildren(); return; }
  tb.replaceChildren(...[['Yes', r.ot / 100], ['No', 1 - r.ot / 100]].map(([label, p]) => {
    const tr = document.createElement('tr');
    odCell(tr, label, 'nob-first');
    odCell(tr, price(p), 'nob-r nob-price');
    return tr;
  }));
});

if (odPanel) {
  const fmtButtons = Array.from(odPanel.querySelectorAll('.nob-fmtbtn'));
  const setFormat = (isAmerican) => {
    OD.american = isAmerican;
    fmtButtons.forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.fmt === 'american') === isAmerican)));
    ODDS.forEach((n) => dash.draw(n));
  };
  fmtButtons.forEach((b) => b.addEventListener('click', () => setFormat(b.dataset.fmt === 'american')));
  odPanel.addEventListener('input', (ev) => { if (ev.target && ev.target.dataset && ev.target.dataset.od) ODDS.forEach((n) => dash.draw(n)); });
  // Alt on its own flips the format while this tab is showing
  let altAlone = false;
  window.addEventListener('keydown', (ev) => {
    if (odPanel.hidden) return;
    altAlone = ev.key === 'Alt';
    if (altAlone) ev.preventDefault();
  });
  window.addEventListener('keyup', (ev) => {
    if (ev.key !== 'Alt' || odPanel.hidden) return;
    ev.preventDefault();
    if (altAlone) setFormat(!OD.american);
    altAlone = false;
  });
}

// ---------- Saves: named What-if settings, kept for this reader, that Overview and Simulation follow ----------
// A save is one saved row: {name, opts (the What-if settings as JSON text), active, at}.
const SV = {rows: [], active: null, loaded: false, pending: {}, failed: false};
const svEl = (k) => (panel ? panel.querySelector('[data-sv="' + k + '"]') : null);
const svRow = (id) => SV.rows.find((r) => r.id === id) || null;
const svOpts = () => (W.cfg ? JSON.stringify(readOpts()) : '');

// The saved rows, with this session's own writes laid over them until the source shows them.
function svRead() {
  const d = dash.data('saves');
  if (d.status !== 'ok' || !Array.isArray(d.data)) return false;
  const rows = d.data.filter((r) => r && typeof r.name === 'string').map((r) => ({id: String(r.id), name: r.name, opts: String(r.opts || ''), active: r.active === true || r.active === 'true', stored: r.active === true || r.active === 'true', at: String(r.at || '')}));
  Object.keys(SV.pending).forEach((id) => {
    const p = SV.pending[id];
    const i = rows.findIndex((r) => r.id === id);
    if (p === null) { if (i < 0) delete SV.pending[id]; else rows.splice(i, 1); return; }
    if (i >= 0 && rows[i].at === p.at) { delete SV.pending[id]; return; }
    if (i >= 0) rows[i] = p; else rows.push(p);
  });
  rows.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  // once loaded, this session's own choice says which save is selected
  if (SV.loaded) rows.forEach((r) => { r.stored = r.active; r.active = r.id === SV.active; });
  SV.rows = rows;
  return true;
}

// Put a save's settings into the controls (null puts the published settings back) and rerun.
function svApply(row) {
  if (!panel) return;
  let o = null;
  if (row) { try { o = JSON.parse(row.opts); } catch (err) { o = null; } }
  panel.querySelectorAll('[data-wi]').forEach((e) => {
    const k = e.dataset.wi;
    if (k === 'sims' || k === 'spread' || k === 'total') return;
    let v;
    if (o && k.indexOf('p.') === 0) { const x = o.out ? o.out[k.slice(2)] : undefined; v = e.type !== 'range' ? x : typeof x === 'number' ? Math.round(x * 100) : x === true ? 100 : x === false ? 0 : undefined; }
    else if (o && k.indexOf('imp.') === 0) v = o.imp ? o.imp[k.slice(4)] : undefined;
    else if (o && k.indexOf('tw.') === 0) { const p = k.split('.'); v = o.tweak && o.tweak[p[1]] ? o.tweak[p[1]][p[2]] : undefined; } else if (o && /^[a-z]+\.[01]$/.test(k)) { const p = k.split('.'); const x = o[p[0]]; v = Array.isArray(x) ? x[Number(p[1])] : (p[1] === '0' && typeof x === 'number' ? x : undefined); } else if (o) v = o[k];
    if (v === undefined) {
      if (e.type === 'checkbox') e.checked = e.defaultChecked;
      else if (e.tagName === 'SELECT') Array.from(e.options).forEach((opt) => { opt.selected = opt.defaultSelected; });
      else e.value = e.defaultValue;
    } else if (e.type === 'checkbox') e.checked = v === true;
    else if (e.tagName === 'SELECT') e.value = v === true ? 'plays' : v === false ? 'out' : 'unc';
    else e.value = String(v);
  });
  dash.draw('wi_val');
  if (W.cfg) changed(0);
}

// Show the published blocks or the save blocks, and set the bar's buttons and notes.
function svSync() {
  const on = !!svRow(SV.active);
  document.querySelectorAll('[data-view]').forEach((e) => { e.hidden = (e.dataset.view === 'sc') !== on; });
  document.querySelectorAll('[data-sv-bar]').forEach((e) => { e.hidden = SV.rows.length === 0; });
  ['rename', 'delete'].forEach((k) => { const b = svEl(k); if (b) b.disabled = !on; });
  const edited = on && W.cfg && svRow(SV.active).opts !== svOpts();
  document.querySelectorAll('[data-sv-msg="unsaved"]').forEach((e) => { e.hidden = !edited; });
  document.querySelectorAll('[data-sv-msg="failed"]').forEach((e) => { e.hidden = !SV.failed; });
}

async function svWrite(job) {
  let ok = true;
  try {
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    const col = db.collection('data/users/' + (await user.id()) + '/whatif/saves');
    await job(col);
  } catch (err) { ok = false; }
  SV.failed = !ok;
  svSync();
  return ok;
}

// Make one save (or none) the one every tab follows, and remember that choice.
function svSelect(id, apply) {
  SV.active = id;
  SV.rows.forEach((r) => { r.active = r.id === id; });
  // rows whose stored flag no longer matches (a new save is written whole, so it is left out)
  const flips = SV.rows.filter((r) => SV.pending[r.id] === undefined && r.stored !== undefined && r.stored !== r.active).map((r) => ({id: r.id, active: r.active}));
  const row = svRow(id);
  const name = svEl('name');
  if (name) name.value = row ? row.name : '';
  if (apply) svApply(row);
  dash.draw('sv_chips');
  svSync();
  if (flips.length) svWrite(async (col) => { for (const r of flips) await col.doc(r.id).update({active: r.active}); });
}

dash.draw('sv_chips', (el) => {
  svRead();
  const chip = (label, id) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'nob-savechip';
    b.textContent = label;
    b.setAttribute('aria-pressed', String((SV.active || '') === id));
    b.addEventListener('click', () => svSelect(id || null, true));
    return b;
  };
  el.replaceChildren(chip('Published', ''), ...SV.rows.map((r) => chip(r.name, r.id)));
});

dash.onData(() => {
  loadConfig();
  if (!svRead()) return;
  if (!SV.loaded) {
    SV.loaded = true;
    const act = SV.rows.filter((r) => r.active).pop();
    if (act) { svSelect(act.id, false); SV.wait = act; }
  } else if (SV.active && !svRow(SV.active)) svSelect(null, false);
  if (SV.wait && W.cfg) { const row = SV.wait; SV.wait = null; svApply(row); }
  svSync();
});

if (panel) {
  const nextName = () => { let n = SV.rows.length + 1; while (SV.rows.some((r) => r.name === 'Save ' + n)) n += 1; return 'Save ' + n; };
  const stamp = () => new Date().toISOString();
  const onSave = () => {
    if (!W.cfg) return;
    const field = svEl('name');
    const name = ((field && field.value) || '').trim().slice(0, 40) || nextName();
    const cur = svRow(SV.active);
    const row = cur && cur.name === name
      ? {id: cur.id, name, opts: svOpts(), active: true, at: stamp()}
      : {id: 's' + Date.now().toString(36), name, opts: svOpts(), active: true, at: stamp()};
    SV.pending[row.id] = row;
    svRead();
    svSelect(row.id, false);
    svWrite((col) => col.doc(row.id).set({name: row.name, opts: row.opts, active: true, at: row.at}));
  };
  const onRename = () => {
    const cur = svRow(SV.active);
    const field = svEl('name');
    const name = ((field && field.value) || '').trim().slice(0, 40);
    if (!cur || !name || name === cur.name) return;
    const row = Object.assign({}, cur, {name, at: stamp()});
    SV.pending[row.id] = row;
    svRead();
    dash.draw('sv_chips');
    svSync();
    svWrite((col) => col.doc(row.id).update({name: row.name, at: row.at}));
  };
  const onDelete = () => {
    const cur = svRow(SV.active);
    if (!cur) return;
    SV.pending[cur.id] = null;
    svRead();
    svSelect(null, false);
    svWrite((col) => col.doc(cur.id).delete());
  };
  [['save', onSave], ['rename', onRename], ['delete', onDelete]].forEach(([k, fn]) => { const b = svEl(k); if (b) b.addEventListener('click', fn); });
  const field = svEl('name');
  if (field) field.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); onSave(); } });
}

// ---------- Overview and Simulation, drawn from the What-if run while a save is selected ----------
const scCell = (tr, text, cls) => { const td = document.createElement('td'); td.className = cls || ''; td.textContent = text; tr.append(td); };
const dataRows = (id) => { const d = dash.data(id); return d.status === 'ok' && Array.isArray(d.data) ? d.data : []; };
const n1 = (v) => (typeof v === 'number' ? v.toFixed(1) : '—');
const s1 = (v) => (typeof v === 'number' ? signed(v, 1) : '—');

dash.draw('sc_compare', (tb) => {
  ensure();
  const r = W.result;
  const head = dataRows('headline');
  if (!r || !head.length) { tb.replaceChildren(); return; }
  const mine = {win: r.win, bwin: 100 - r.win, spread: r.marginMedian, total: r.totalMean};
  tb.replaceChildren(...head.map((h) => {
    const tr = document.createElement('tr');
    tr.dataset.key = h.key;
    const v = mine[h.key];
    scCell(tr, h.metric, 'nob-first');
    scCell(tr, n1(v), 'nob-r nob-lead');
    scCell(tr, n1(h.simulator), 'nob-r');
    scCell(tr, n1(h.market), 'nob-r');
    scCell(tr, typeof v === 'number' && typeof h.market === 'number' ? s1(v - h.market) : '—', 'nob-r');
    return tr;
  }));
});

dash.draw('sc_lineup', (tb) => {
  ensure();
  const r = W.result;
  const rows = dataRows('scenarios');
  if (!r) { tb.replaceChildren(); return; }
  const cur = svRow(SV.active);
  const line = (key, label, a, b, win, margin, total, lead) => {
    const tr = document.createElement('tr');
    if (key) tr.dataset.key = key;
    scCell(tr, label, 'nob-first');
    [n1(a), n1(b), n1(win), s1(margin), n1(total)].forEach((t) => scCell(tr, t, 'nob-r' + (lead ? ' nob-lead' : '')));
    return tr;
  };
  tb.replaceChildren(line('', cur ? cur.name : 'What-if', r.aPts, r.bPts, r.win, r.marginMean, r.totalMean, true),
    ...rows.map((x) => line(x.key, x.key === 'today' ? 'Published' : x.lineup, x.a_pts, x.b_pts, x.a_win_pct, x.margin, x.total, false)));
});

dash.draw('sc_margin', (el) => {
  ensure();
  const r = W.result;
  el.classList.toggle('dash-skeleton', !r);
  if (!r) { el.replaceChildren(); return; }
  UI.marginChart(el, UI.chartFrame(el), marginBins(r), [
    {v: r.marginMedian, t: 'Median ' + signed(r.marginMedian, 1)},
    {v: -GAME.line, t: 'Market ' + signed(-GAME.line, 1)},
  ]);
});

dash.draw('sc_total', (el) => {
  ensure();
  const r = W.result;
  el.classList.toggle('dash-skeleton', !r);
  if (!r) { el.replaceChildren(); return; }
  const rows = [{bin: '8 or fewer', lo: 5, hi: 8, pct: share(r.total, (t) => t <= 8)}];
  for (let lo = 9; lo < 89; lo += 4) { const a = lo; rows.push({bin: a + ' to ' + (a + 3), lo: a, hi: a + 3, pct: share(r.total, (t) => t >= a && t <= a + 3)}); }
  rows.push({bin: '89 or more', lo: 89, hi: 92, pct: share(r.total, (t) => t >= 89)});
  UI.histogram(el, UI.chartFrame(el), rows, {
    label: 'Histogram of the simulated total points.',
    color: () => dash.colors[0],
    pos: (v) => (v - 5 + 0.5) / 4,
    name: (d) => (/fewer|more/.test(d.bin) ? d.bin + ' points' : d.lo + ' to ' + d.hi + ' points'),
    ticks: [10, 20, 30, 40, 50, 60, 70, 80].map((v) => ({v, t: String(v)})),
    refs: [{v: r.totalMean, t: 'Save ' + r.totalMean.toFixed(1)}, {v: GAME.total, t: 'Market ' + GAME.total.toFixed(1)}],
  });
});

dash.draw('sc_outcomes', (el) => {
  ensure();
  const r = W.result;
  el.classList.toggle('dash-skeleton', !r);
  if (!r) { el.replaceChildren(); return; }
  const row = (outcome, t, sign, lo, hi) => ({outcome, side: GAME.names[t], pct: share(r.margin, (m) => m * sign >= lo && m * sign <= hi)});
  UI.outcomesChart(el, UI.chartFrame(el), [
    row(TEAMS[0] + ' by 14+', 0, 1, 14, 999), row(TEAMS[0] + ' by 7-13', 0, 1, 7, 13), row(TEAMS[0] + ' by 1-6', 0, 1, 1, 6),
    row(TEAMS[1] + ' by 1-6', 1, -1, 1, 6), row(TEAMS[1] + ' by 7-13', 1, -1, 7, 13), row(TEAMS[1] + ' by 14+', 1, -1, 14, 999),
  ]);
});

// a player's status beside his slider, from the lineup news, with the reason on hover
dash.draw('wi_stat', (el) => {
  const d = dash.data('news');
  const row = d.status === 'ok' && Array.isArray(d.data) ? d.data.find((r) => r.key === el.dataset.key) : null;
  if (!row) { el.replaceChildren(); el.textContent = '—'; return; }
  const pill = document.createElement('span');
  pill.className = 'nob-pill nob-pill-' + (row.kind || 'flag');
  pill.textContent = {Starting: 'START', Probable: 'PROB', Questionable: 'QUES', Out: 'OUT', Injured: 'INJ'}[row.status] || row.status;
  pill.title = row.status + (row.detail ? ': ' + row.detail : '');
  el.replaceChildren(pill);
});

// click a player's name to open his last three seasons and his own adjustment
if (panel) {
  panel.querySelectorAll('[data-wi-open]').forEach((b) => b.addEventListener('click', () => {
    const open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(open));
    panel.querySelectorAll('[data-hist="' + b.dataset.wiOpen + '"]').forEach((box) => { box.hidden = !open; });
    if (open) { dash.draw('wi_hist'); dash.draw('wi_val'); }
  }));
}
dash.draw('wi_hist', (tb) => {
  const d = dash.data('player_history');
  const rows = d.status === 'ok' && Array.isArray(d.data) ? d.data.filter((r) => r.player === tb.dataset.player).sort((x, y) => y.season - x.season) : [];
  tb.replaceChildren(...rows.map((r) => {
    const tr = document.createElement('tr');
    tr.dataset.key = r.key;
    [[String(r.season), 'nob-first'], [r.team || '—', ''], [r.line || '—', '']].forEach(([text, cls]) => { const td = document.createElement('td'); td.className = cls; td.textContent = text; tr.append(td); });
    return tr;
  }));
});
