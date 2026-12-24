// What-if tab: reads the controls, reruns the simulator in the browser, and draws the result
// next to a base run made with the published settings (same games count and seed).
const SIM = window.nobSim;
const UI = window.nob;
const W = {cfg: null, status: 'loading', result: null, base: {}, n: 0, running: false, pending: true, runId: 0, timer: null, error: ''};
const panel = document.querySelector('#whatif');
const ctl = (k) => (panel ? panel.querySelector('[data-wi="' + k + '"]') : null);
const num = (k, fallback) => { const e = ctl(k); const v = e ? Number(e.value) : NaN; return Number.isFinite(v) ? v : fallback; };
const chk = (k) => { const e = ctl(k); return e ? e.checked : false; };
const tri = (k) => { const e = ctl(k); const v = e ? e.value : 'unc'; return v === 'plays' ? true : v === 'out' ? false : null; };
const FIELD = ['fd_scores', 'fd_line', 'fd_field', 'fd_drives'];
const ODDS = ['od_status', 'od_board', 'od_spreads', 'od_totals', 'od_team', 'od_margin', 'od_ot'];
const DRAWN = ['wi_num', 'wi_status', 'wi_chart', 'wi_box'].concat(FIELD, ODDS);
const redraw = () => DRAWN.forEach((n) => dash.draw(n));

function readOpts() {
  const o = SIM.defaults(W.cfg);
  o.ul = {garner: chk('ul.garner'), gordon: chk('ul.gordon'), jensen: chk('ul.jensen'), wright: chk('ul.wright'), bates: chk('ul.bates')};
  o.jsu = {creel: chk('jsu.creel'), fegans: tri('jsu.fegans'), stancil: tri('jsu.stancil')};
  o.moran = num('moran', 35) / 100;
  o.palmerShare = num('palmer', 20) / 100;
  o.sos = num('sos', 1.5);
  o.site = num('site', 1);
  o.tempo = num('tempo', 32);
  ['UL', 'JSU'].forEach((t) => ['rushO', 'passO', 'rushD', 'passD'].forEach((k) => { o.tweak[t][k] = num('tw.' + t + '.' + k, 0); }));
  return o;
}

function loadConfig() {
  const d = dash.data('sim_config');
  W.status = d.status;
  if (d.status !== 'ok' || W.cfg || !Array.isArray(d.data)) return;
  const cfg = {};
  d.data.forEach((r) => { cfg[r.key] = typeof r.json === 'string' ? JSON.parse(r.json) : r.json; });
  if (cfg.UL && cfg.JSU && cfg.ASSUME && cfg.FBS && cfg.ENGINE) W.cfg = cfg;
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

const share = (arr, test) => { let c = 0; for (let i = 0; i < arr.length; i++) if (test(arr[i])) c += 1; return 100 * c / arr.length; };
const signed = (v, places) => (v > 0 ? '+' : '') + v.toFixed(places);

dash.draw('wi_num', (el) => {
  ensure();
  const r = W.result;
  const b = W.base[W.n];
  if (el.dataset.sk) el.classList.toggle('dash-skeleton', !r);
  el.style.opacity = W.running || W.pending ? '0.45' : '';
  if (!r || !b) { el.textContent = '—'; return; }
  const spread = num('spread', 6.5);
  const total = num('total', 48.5);
  const out = {
    win: () => r.win.toFixed(1) + '%', win_base: () => b.win.toFixed(1) + '%', win_delta: () => signed(r.win - b.win, 1),
    margin: () => signed(r.marginMean, 1), margin_base: () => signed(b.marginMean, 1), margin_delta: () => signed(r.marginMean - b.marginMean, 1),
    total: () => r.totalMean.toFixed(1), total_base: () => b.totalMean.toFixed(1), total_delta: () => signed(r.totalMean - b.totalMean, 1),
    ul: () => r.ulPts.toFixed(1), jsu: () => r.jsuPts.toFixed(1), ul_base: () => b.ulPts.toFixed(1), jsu_base: () => b.jsuPts.toFixed(1),
    cover_ul: () => share(r.margin, (m) => m > spread).toFixed(1) + '%',
    cover_jsu: () => share(r.margin, (m) => m < spread).toFixed(1) + '%',
    over: () => share(r.total, (t) => t > total).toFixed(1) + '%',
    under: () => share(r.total, (t) => t < total).toFixed(1) + '%',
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

dash.draw('wi_chart', (el) => {
  ensure();
  const r = W.result;
  el.classList.toggle('dash-skeleton', !r);
  if (!r) { el.replaceChildren(); return; }
  const rows = [];
  const add = (bin, lo, hi, side, test) => rows.push({bin, lo, hi, side, pct: share(r.margin, test)});
  add('-46 or less', -48, -46, 'Jacksonville State', (m) => m <= -46);
  for (let lo = -45; lo < 0; lo += 3) { const a = lo; add(a + ' to ' + (a + 2), a, a + 2, 'Jacksonville State', (m) => m >= a && m <= a + 2); }
  for (let lo = 1; lo < 46; lo += 3) { const a = lo; add('+' + a + ' to +' + (a + 2), a, a + 2, 'Louisiana', (m) => m >= a && m <= a + 2); }
  add('+46 or more', 46, 48, 'Louisiana', (m) => m >= 46);
  const spread = num('spread', 6.5);
  UI.marginChart(el, UI.chartFrame(el), rows, [
    {v: r.marginMedian, t: 'Median ' + signed(r.marginMedian, 1)},
    {v: spread, t: 'Line ' + signed(spread, 1)},
  ]);
});

dash.draw('wi_box', (tb) => {
  ensure();
  const r = W.result;
  if (!r) { tb.replaceChildren(); return; }
  const cell = (text, cls) => { const td = document.createElement('td'); td.className = cls; td.textContent = text; return td; };
  tb.replaceChildren(...[['UL', r.ul], ['JSU', r.jsu]].map(([name, t]) => {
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
  };
  panel.addEventListener('input', onEdit);
  panel.addEventListener('change', onEdit);
  panel.querySelectorAll('[data-wi-reset]').forEach((b) => b.addEventListener('click', () => {
    panel.querySelectorAll('[data-wi]').forEach((e) => {
      if (e.type === 'checkbox') e.checked = e.defaultChecked;
      else if (e.tagName === 'SELECT') Array.from(e.options).forEach((opt) => { opt.selected = opt.defaultSelected; });
      else e.value = e.defaultValue;
    });
    dash.draw('wi_val');
    changed(0);
  }));
}

// ---------- Field tab: the most common final scores, and one simulated game drawn play by play ----------
const FD = {forResult: null, scores: [], pick: 0, game: null, refocus: false};
const TEAMS = ['UL', 'JSU'];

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
    score.textContent = s.ul >= s.jsu ? 'UL ' + s.ul + '-' + s.jsu : 'JSU ' + s.jsu + '-' + s.ul;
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
  const svg = c.svg(h, 'Drive chart of one simulated game. Each row is a drive and each segment is a play. Louisiana drives left to right.');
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
// share of games on each side of a line, pushes left out
function twoWay(n, side) {
  let a = 0; let b = 0;
  for (let i = 0; i < n; i++) { const v = side(i); if (v > 0) a += 1; else if (v < 0) b += 1; }
  return a + b ? [a / (a + b), b / (a + b)] : [0, 0];
}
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
  const h = -odNum('spread', 6.5);
  const tot = odNum('total', 48.5);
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
  const main = -odNum('spread', 6.5);
  tb.replaceChildren(...ladder(main, [-20.5, -17.5, -14.5, -10.5, -7.5, -6.5, -3.5, -2.5, -1.5, 1.5, 2.5, 3.5, 6.5, 7.5, 10.5, 14.5]).map((h) => {
    const p = twoWay(r.n, (i) => r.margin[i] + h);
    const tr = document.createElement('tr');
    if (h === main) tr.className = 'nob-mainrow';
    odCell(tr, 'UL ' + lineText(h), 'nob-first');
    odCell(tr, price(p[0]), 'nob-r nob-price');
    odCell(tr, 'JSU ' + lineText(-h), '');
    odCell(tr, price(p[1]), 'nob-r nob-price');
    return tr;
  }));
});

dash.draw('od_totals', (tb) => {
  const r = odRun();
  if (!r) { tb.replaceChildren(); return; }
  const main = odNum('total', 48.5);
  tb.replaceChildren(...ladder(main, [30.5, 33.5, 36.5, 37.5, 40.5, 41.5, 44.5, 47.5, 48.5, 51.5, 54.5, 57.5]).map((line) => {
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
  const lines = t === 0 ? [13.5, 16.5, 17.5, 20.5, 23.5, 24.5, 27.5, 30.5] : [9.5, 10.5, 13.5, 16.5, 17.5, 20.5, 23.5, 27.5];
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
