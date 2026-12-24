// ---------- values worked out from the data ----------
dash.calc('news_counts', {
  inputs: ['news'],
  title: 'Availability counts by team',
  description: 'Players out, uncertain, and with a different status from the last game, counted from the lineup news table.',
  fn: (news) => Array.from(new Set(news.map((r) => r.team))).map((team) => {
    const rows = news.filter((r) => r.team === team);
    return {
      team,
      out: rows.filter((r) => r.kind === 'out').length,
      uncertain: rows.filter((r) => r.kind === 'uncertain').length,
      changed: rows.filter((r) => r.changed === 'Yes').length,
    };
  }),
});

// ---------- formatting ----------
const FMT = {
  pct: (v) => v.toFixed(1) + '%',
  n1: (v) => v.toFixed(1),
  n2: (v) => v.toFixed(2),
  n0: (v) => v.toFixed(0),
  int: (v) => d3.format(',')(v),
  signed: (v) => (v > 0 ? '+' : '') + v.toFixed(1),
  auto: (v) => d3.format(',')(v),
};
const show = (v, f) => {
  if (v === null || v === undefined || v === '') return '—';
  return typeof v === 'number' && FMT[f] ? FMT[f](v) : String(v);
};
const GAME = window.nobGame;
const TEAM_COLOR = (team) => dash.colors[team === GAME.names[0] ? 0 : 1];
const ABBR = {[GAME.names[0]]: GAME.abbr[0], [GAME.names[1]]: GAME.abbr[1]};
window.nobTeam = '';
window.nobLineup = 'Today';

// ---------- single figures ----------
dash.draw('val', (el) => {
  const d = dash.data(el.dataset.source);
  el.classList.toggle('dash-skeleton', d.status === 'loading');
  if (d.status !== 'ok' || !Array.isArray(d.data)) { el.textContent = '—'; return; }
  let row;
  if (el.dataset.where) {
    const i = el.dataset.where.indexOf('=');
    const col = el.dataset.where.slice(0, i);
    const want = el.dataset.where.slice(i + 1);
    row = d.data.find((r) => String(r[col]) === want);
  } else {
    row = d.data[Number(el.dataset.row) || 0];
  }
  el.textContent = row ? show(row[el.dataset.field], el.dataset.fmt) : '—';
});

// ---------- tables ----------
const pillKind = (text) => {
  const t = String(text || '').toLowerCase();
  if (t.startsWith('out') || t.startsWith('injured')) return 'out';
  if (t.startsWith('questionable') || t.startsWith('uncertain') || t.startsWith('doubtful') || t.startsWith('may not')) return 'uncertain';
  if (t.startsWith('probable') || t.startsWith('flagged') || t.startsWith('assumed')) return 'flag';
  return 'in';
};

function table(name, id, cols, opt) {
  const o = opt || {};
  dash.draw(name, (tb) => {
    const d = dash.data(id);
    const message = (text) => {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = cols.length;
      td.className = 'nob-msg';
      td.textContent = text;
      tr.append(td);
      tb.replaceChildren(tr);
    };
    if (d.status !== 'ok') { message(d.status === 'error' ? "This table couldn't load." : '—'); return; }
    let rows = d.data;
    if (o.team && window.nobTeam) rows = rows.filter((r) => r.team === window.nobTeam);
    if (!rows.length) { message('Nothing to show for this team.'); return; }
    tb.replaceChildren(...rows.map((r) => {
      const tr = document.createElement('tr');
      tr.dataset.key = String(r.key);
      cols.forEach((c, i) => {
        const td = document.createElement('td');
        const cls = [];
        if (c.f || c.right) cls.push('nob-r');
        if (c.wrap) cls.push('nob-wrap');
        if (c.nowrap) cls.push('nob-nowrap');
        if (i === 0) cls.push('nob-first');
        td.className = cls.join(' ');
        const v = r[c.k];
        if (c.pill && (v === '' || v === null || v === undefined)) {
          td.textContent = '';
        } else if (c.pill) {
          const s = document.createElement('span');
          s.className = 'nob-pill nob-pill-' + (r.kind || pillKind(v));
          s.textContent = show(v);
          td.append(s);
        } else if (c.link) {
          const url = String(r[c.link] || '');
          if (/^https?:\/\//.test(url)) {
            const a = document.createElement('a');
            a.className = 'nob-link';
            a.href = url;
            a.target = '_blank';
            a.rel = 'noopener';
            a.textContent = show(v);
            td.append(a);
          } else {
            td.textContent = show(v);
          }
        } else {
          td.textContent = v === '' ? '' : c.abbr ? ABBR[v] || show(v) : show(v, c.f);
        }
        tr.append(td);
      });
      return tr;
    }));
  });
}

table('t_headline', 'headline', [{k: 'metric'}, {k: 'simulator', f: 'n1'}, {k: 'market', f: 'n1'}, {k: 'gap', f: 'signed'}]);
table('t_box', 'box', [{k: 'team', abbr: true}, {k: 'points', f: 'n1'}, {k: 'plays', f: 'n1'}, {k: 'yards', f: 'n0'}, {k: 'ypp', f: 'n2'}, {k: 'rush_att', f: 'n1'}, {k: 'rush_yds', f: 'n0'}, {k: 'comp', f: 'n1'}, {k: 'att', f: 'n1'}, {k: 'pass_yds', f: 'n0'}, {k: 'sacks', f: 'n1'}, {k: 'turnovers', f: 'n2'}, {k: 'third_pct', f: 'n1'}, {k: 'rz_td_pct', f: 'n1'}, {k: 'td', f: 'n2'}, {k: 'fg', f: 'n2'}]);
table('t_scenarios', 'scenarios', [{k: 'lineup'}, {k: 'a_pts', f: 'n1'}, {k: 'b_pts', f: 'n1'}, {k: 'a_win_pct', f: 'n1'}, {k: 'margin', f: 'signed'}, {k: 'total', f: 'n1'}, {k: 'market_ref'}]);
table('t_sens', 'sensitivity', [{k: 'scenario'}, {k: 'a_win_pct', f: 'n1'}, {k: 'win_change', f: 'signed'}, {k: 'margin', f: 'signed'}, {k: 'total', f: 'n1'}]);
table('t_units', 'units', [{k: 'team', abbr: true}, {k: 'lineup'}, {k: 'rush_off', f: 'n1'}, {k: 'pass_off', f: 'n1'}, {k: 'offense', f: 'n1'}, {k: 'rush_def', f: 'n1'}, {k: 'pass_def', f: 'n1'}, {k: 'defense', f: 'n1'}]);
table('t_qbs', 'qbs', [{k: 'qb'}, {k: 'team', abbr: true}, {k: 'status', pill: true}, {k: 'reason'}, {k: 'comp_pct', f: 'n1'}, {k: 'yds_per_comp', f: 'n1'}, {k: 'int_pct', f: 'n1'}, {k: 'sack_pct', f: 'n1'}, {k: 'scramble_pct', f: 'n1'}, {k: 'anya', f: 'n2'}, {k: 'grade', f: 'n1'}], {team: true});
table('t_rushers', 'rushers', [{k: 'player'}, {k: 'team', abbr: true}, {k: 'status', pill: true}, {k: 'reason'}, {k: 'carries', f: 'n0'}, {k: 'yards', f: 'int'}, {k: 'ypc', f: 'n2'}, {k: 'reg_ypc', f: 'n2'}, {k: 'grade', f: 'n1'}, {k: 'bowl_share_pct', f: 'n0'}], {team: true});
table('t_receivers', 'receivers', [{k: 'player'}, {k: 'team', abbr: true}, {k: 'status', pill: true}, {k: 'reason'}, {k: 'rec', f: 'n0'}, {k: 'yards', f: 'n0'}, {k: 'ypr', f: 'n1'}, {k: 'yard_share_pct', f: 'n1'}], {team: true});
table('t_defenders', 'defenders', [{k: 'player'}, {k: 'team', abbr: true}, {k: 'pos'}, {k: 'status', pill: true}, {k: 'reason'}, {k: 'tackles', f: 'n0'}, {k: 'sacks', f: 'n1'}, {k: 'pd', f: 'n0'}, {k: 'ints', f: 'n0'}, {k: 'prod_index', f: 'n1'}], {team: true});
table('t_news', 'news', [{k: 'team', abbr: true}, {k: 'player', nowrap: true}, {k: 'pos'}, {k: 'status', pill: true}, {k: 'changed'}, {k: 'detail', wrap: true}, {k: 'source', link: 'url', nowrap: true}], {team: true});
table('t_coaching', 'coaching', [{k: 'team', abbr: true}, {k: 'coach'}, {k: 'role'}, {k: 'change'}, {k: 'bowl'}, {k: 'source', link: 'url'}], {team: true});
table('t_calibration', 'calibration', [{k: 'team', abbr: true}, {k: 'measure'}, {k: 'model', f: 'n1'}, {k: 'actual', f: 'n1'}, {k: 'diff', f: 'signed'}]);
table('t_assumptions', 'assumptions', [{k: 'setting'}, {k: 'value', right: true}]);
table('t_in_engine', 'in_engine', [{k: 'setting'}, {k: 'value', right: true}]);
table('t_in_engine_team', 'in_engine_team', [{k: 'setting'}, {k: 'a', right: true}, {k: 'b', right: true}, {k: 'fbs', right: true}]);

// Side-by-side team comparison: stat label, then one column per team, with optional group rows.
function cmpTable(name, id, o) {
  dash.draw(name, (tb) => {
    const d = dash.data(id);
    const n = 1 + o.cols.length;
    if (d.status !== 'ok') {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = n;
      td.className = 'nob-msg';
      td.textContent = d.status === 'error' ? "This table couldn't load." : '—';
      tr.append(td);
      tb.replaceChildren(tr);
      return;
    }
    const rows = o.filter ? d.data.filter(o.filter) : d.data;
    const out = [];
    let last = null;
    rows.forEach((r) => {
      if (o.group && r[o.group] !== last) {
        last = r[o.group];
        const g = document.createElement('tr');
        g.className = 'nob-grp';
        const gd = document.createElement('td');
        gd.colSpan = n;
        gd.textContent = last;
        g.append(gd);
        out.push(g);
      }
      const tr = document.createElement('tr');
      tr.dataset.key = String(r.key);
      const lab = document.createElement('td');
      lab.className = 'nob-first';
      lab.textContent = show(r.stat);
      tr.append(lab);
      const nums = o.cols.map((k) => r[k]).filter((v) => typeof v === 'number');
      const places = Math.min(3, d3.max(nums, (v) => (String(v).split('.')[1] || '').length) || 0);
      const fmt = d3.format(',.' + places + 'f');
      let lead = null;
      if (r.better && typeof r.a === 'number' && typeof r.b === 'number' && r.a !== r.b) {
        lead = (r.better === 'high') === (r.a > r.b) ? 'a' : 'b';
      }
      o.cols.forEach((k) => {
        const td = document.createElement('td');
        td.className = 'nob-r' + (k === lead ? ' nob-lead' : '') + (k === 'fbs' ? ' nob-dim' : '');
        const v = r[k];
        td.textContent = typeof v === 'number' ? fmt(v) : show(v);
        if ((r.est || '').indexOf(k) >= 0) {
          const sup = document.createElement('sup');
          sup.textContent = '*';
          td.append(sup);
        }
        tr.append(td);
      });
      out.push(tr);
    });
    tb.replaceChildren(...out);
  });
}
cmpTable('t_in_matchup', 'in_matchup', {cols: ['a', 'b']});
cmpTable('t_in_rates', 'in_rates', {cols: ['a', 'b', 'fbs'], group: 'side', filter: (r) => r.lineup === window.nobLineup});
cmpTable('t_in_stats', 'in_stats', {cols: ['a', 'b'], group: 'group'});

// ---------- chart helpers ----------
function chartFrame(el) {
  el.replaceChildren();
  const w = Math.max(240, el.clientWidth);
  const tip = document.createElement('div');
  tip.className = 'nob-tip';
  tip.hidden = true;
  return {
    w, tip,
    svg: (h, label) => {
      const s = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('role', 'img').attr('aria-label', label);
      el.append(tip);
      return s;
    },
  };
}

function chartStart(el, ids) {
  const ds = ids.map((i) => dash.data(i));
  el.classList.toggle('dash-skeleton', ds.some((d) => d.status === 'loading'));
  if (!ds.every((d) => d.status === 'ok')) {
    el.replaceChildren();
    const p = document.createElement('p');
    p.className = 'nob-msg';
    p.textContent = ds.some((d) => d.status === 'error') ? "This chart couldn't load." : '—';
    el.append(p);
    return null;
  }
  const c = chartFrame(el);
  c.data = ds.map((d) => d.data);
  return c;
}

function tipBind(sel, el, tip, lines) {
  sel.on('pointerenter pointermove', (ev, d) => {
    tip.replaceChildren(...lines(d).map((text, i) => {
      const div = document.createElement('div');
      if (i === 0) div.className = 'nob-tip-h';
      div.textContent = text;
      return div;
    }));
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    let x = ev.clientX - r.left + 12;
    let y = ev.clientY - r.top + 12;
    if (x + tip.offsetWidth > r.width) x = Math.max(0, ev.clientX - r.left - tip.offsetWidth - 12);
    if (y + tip.offsetHeight > r.height) y = Math.max(0, ev.clientY - r.top - tip.offsetHeight - 12);
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }).on('pointerleave', () => { tip.hidden = true; });
}

// Histogram of percentage bins with labelled reference lines.
function histogram(el, c, rows, o) {
  const h = 280;
  const m = {t: 30, r: 10, b: 28, l: 38};
  const svg = c.svg(h, o.label);
  const iw = c.w - m.l - m.r;
  const ih = h - m.t - m.b;
  const step = iw / rows.length;
  const y = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.pct) || 1]).nice(4).range([ih, 0]);
  const g = svg.append('g').attr('transform', `translate(${m.l},${m.t})`);
  const yt = y.ticks(4);
  g.selectAll('line.nob-grid').data(yt).join('line').attr('class', 'nob-grid').attr('x1', 0).attr('x2', iw).attr('y1', (d) => y(d)).attr('y2', (d) => y(d));
  g.selectAll('text.nob-ytick').data(yt).join('text').attr('class', 'nob-tick nob-ytick').attr('x', -6).attr('y', (d) => y(d)).attr('dy', '0.32em').attr('text-anchor', 'end').text((d) => d + '%');
  g.selectAll('rect.nob-bar').data(rows).join('rect').attr('class', 'nob-bar')
    .attr('x', (d, i) => i * step + 0.5).attr('width', Math.max(1, step - 1))
    .attr('y', (d) => y(d.pct)).attr('height', (d) => ih - y(d.pct)).attr('rx', 1)
    .style('fill', (d) => o.color(d));
  g.append('line').attr('class', 'nob-axis').attr('x1', 0).attr('x2', iw).attr('y1', ih).attr('y2', ih);
  const ticks = c.w < 460 ? o.ticks.filter((t, i) => i % 2 === 0) : o.ticks;
  g.selectAll('text.nob-xtick').data(ticks).join('text').attr('class', 'nob-tick nob-xtick')
    .attr('x', (d) => o.pos(d.v) * step).attr('y', ih + 18).attr('text-anchor', 'middle').text((d) => d.t);
  const refs = o.refs.slice().sort((a, b) => a.v - b.v);
  refs.forEach((r, i) => {
    const x = o.pos(r.v) * step;
    g.append('line').attr('class', r.solid ? 'nob-ref-solid' : 'nob-ref').attr('x1', x).attr('x2', x).attr('y1', -6).attr('y2', ih);
    const left = refs.length > 1 && i === 0;
    g.append('text').attr('class', 'nob-reflabel').attr('x', x + (left ? -5 : 5)).attr('y', -12)
      .attr('text-anchor', left ? 'end' : 'start').text(r.t);
  });
  const hit = g.selectAll('rect.nob-hit').data(rows).join('rect').attr('class', 'nob-hit')
    .attr('x', (d, i) => i * step).attr('width', step).attr('y', 0).attr('height', ih);
  tipBind(hit, el, c.tip, (d) => [o.name(d), d.pct.toFixed(1) + '% of simulated games']);
}

const pick = (rows, key) => rows.find((r) => r.key === key) || {};

// Margin histogram: 3-point bins that skip zero, coloured by winner, with labelled reference lines.
function marginChart(el, c, rows, refs) {
  const first = rows[0].lo;
  const nNeg = rows.filter((r) => r.hi < 0).length;
  const pos = (v) => (v <= -0.5 ? (v - first + 0.5) / 3 : v >= 0.5 ? nNeg + (v - 0.5) / 3 : nNeg);
  const name = (d) => {
    const who = d.side;
    const a = Math.min(Math.abs(d.lo), Math.abs(d.hi));
    const b = Math.max(Math.abs(d.lo), Math.abs(d.hi));
    return /or (less|more)/.test(d.bin) ? `${who} by ${a} or more` : `${who} by ${a} to ${b}`;
  };
  histogram(el, c, rows, {
    label: 'Histogram of the simulated final margin. Bars right of zero are ' + GAME.names[0] + ' wins.',
    color: (d) => TEAM_COLOR(d.side),
    pos, name, refs,
    ticks: [-40, -30, -20, -10, 0, 10, 20, 30, 40].map((v) => ({v, t: v > 0 ? '+' + v : String(v)})),
  });
}

dash.draw('chart_margin', (el) => {
  const c = chartStart(el, ['margin_dist', 'sim_summary', 'headline']);
  if (!c) return;
  const [rows, sim, head] = c.data;
  marginChart(el, c, rows, [
    {v: sim[0].margin_median, t: 'Median ' + FMT.signed(sim[0].margin_median)},
    {v: pick(head, 'spread').market, t: 'Market ' + FMT.signed(pick(head, 'spread').market)},
  ]);
});

dash.draw('chart_total', (el) => {
  const c = chartStart(el, ['total_dist', 'sim_summary', 'headline']);
  if (!c) return;
  const [rows, sim, head] = c.data;
  const first = rows[0].lo;                      // bins are 4 wide
  histogram(el, c, rows, {
    label: 'Histogram of the simulated total points.',
    color: () => dash.colors[0],
    pos: (v) => (v - first + 0.5) / 4,
    name: (d) => (/fewer|more/.test(d.bin) ? d.bin + ' points' : `${d.lo} to ${d.hi} points`),
    ticks: [10, 20, 30, 40, 50, 60, 70, 80].map((v) => ({v, t: String(v)})),
    refs: [
      {v: sim[0].total_mean, t: 'Simulator ' + FMT.n1(sim[0].total_mean)},
      {v: pick(head, 'total').market, t: 'Market ' + FMT.n1(pick(head, 'total').market)},
    ],
  });
});

dash.draw('chart_outcomes', (el) => {
  const c = chartStart(el, ['outcomes']);
  if (!c) return;
  outcomesChart(el, c, c.data[0]);
});

function outcomesChart(el, c, rows) {
  const rowH = 42;
  const svg = c.svg(rows.length * rowH + 4, 'Bar chart of the share of simulated games in each margin range.');
  const x = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.pct) || 1]).range([0, c.w - 56]);
  const g = svg.selectAll('g.nob-row').data(rows).join('g').attr('class', 'nob-row').attr('transform', (d, i) => `translate(0,${i * rowH})`);
  g.append('text').attr('class', 'nob-rowlabel').attr('x', 0).attr('y', 13).text((d) => d.outcome);
  g.append('rect').attr('x', 0).attr('y', 20).attr('height', 12).attr('rx', 2).attr('width', (d) => Math.max(1, x(d.pct))).style('fill', (d) => TEAM_COLOR(d.side));
  g.append('text').attr('class', 'nob-val').attr('x', (d) => x(d.pct) + 6).attr('y', 30).text((d) => d.pct.toFixed(1) + '%');
  const hit = g.append('rect').attr('class', 'nob-hit').attr('x', 0).attr('y', 0).attr('width', c.w).attr('height', rowH);
  tipBind(hit, el, c.tip, (d) => [d.outcome, d.pct.toFixed(1) + '% of simulated games']);
}

dash.draw('chart_sens', (el) => {
  const c = chartStart(el, ['sensitivity']);
  if (!c) return;
  const rows = c.data[0];
  const rowH = 40;
  const top = 18;
  const h = top + rows.length * rowH + 26;
  const svg = c.svg(h, 'Dot plot of ' + GAME.names[0] + ' win probability under each changed assumption.');
  const ext = d3.extent(rows, (r) => r.a_win_pct);
  const x = d3.scaleLinear().domain([Math.floor(ext[0] - 2), Math.ceil(ext[1] + 2)]).range([6, c.w - 58]);
  const base = rows[0];
  const bottom = top + rows.length * rowH;
  x.ticks(4).forEach((t) => {
    svg.append('text').attr('class', 'nob-tick').attr('x', x(t)).attr('y', bottom + 18).attr('text-anchor', 'middle').text(t + '%');
  });
  svg.append('line').attr('class', 'nob-ref').attr('x1', x(base.a_win_pct)).attr('x2', x(base.a_win_pct)).attr('y1', top - 4).attr('y2', bottom);
  const g = svg.selectAll('g.nob-row').data(rows).join('g').attr('class', 'nob-row').attr('transform', (d, i) => `translate(0,${top + i * rowH})`);
  g.append('text').attr('class', 'nob-rowlabel').attr('x', 6).attr('y', 12).text((d) => d.scenario);
  g.append('line').attr('class', 'nob-track').attr('x1', x.range()[0]).attr('x2', x.range()[1]).attr('y1', 26).attr('y2', 26);
  g.append('circle').attr('cx', (d) => x(d.a_win_pct)).attr('cy', 26).attr('r', 6).style('fill', dash.colors[0]);
  g.append('text').attr('class', 'nob-val').attr('x', c.w - 2).attr('y', 30).attr('text-anchor', 'end').text((d) => d.a_win_pct.toFixed(1) + '%');
  const hit = g.append('rect').attr('class', 'nob-hit').attr('x', 0).attr('y', 0).attr('width', c.w).attr('height', rowH);
  tipBind(hit, el, c.tip, (d) => [d.scenario, `${GAME.names[0]} wins ${d.a_win_pct.toFixed(1)}%`, `Margin ${FMT.signed(d.margin)}, total ${d.total.toFixed(1)}`]);
});

dash.draw('chart_units', (el) => {
  const c = chartStart(el, ['units']);
  if (!c) return;
  const rows = c.data[0];
  const UNITS = [['rush_off', 'Rush offense'], ['pass_off', 'Pass offense'], ['rush_def', 'Rush defense'], ['pass_def', 'Pass defense']];
  const teams = Array.from(new Set(rows.map((r) => r.team)));
  const items = [];
  teams.forEach((team) => {
    const season = rows.find((r) => r.team === team && r.lineup === 'Season');
    const today = rows.find((r) => r.team === team && r.lineup === 'Today');
    if (!season || !today) return;
    items.push({head: team});
    UNITS.forEach(([k, label]) => items.push({team, label, season: season[k], today: today[k]}));
  });
  const rowH = 28;
  const top = 22;
  const h = top + items.length * rowH + 24;
  const svg = c.svg(h, 'Unit ratings for each team, season lineup compared with today.');
  const lw = c.w < 420 ? 92 : 110;
  const vals = items.filter((d) => !d.head).flatMap((d) => [d.season, d.today]);
  const x = d3.scaleLinear().domain([Math.min(25, Math.floor(d3.min(vals) - 3)), Math.max(65, Math.ceil(d3.max(vals) + 3))]).range([lw, c.w - 40]);
  const bottom = top + items.length * rowH;
  [30, 40, 50, 60].forEach((t) => {
    svg.append('line').attr('class', t === 50 ? 'nob-ref' : 'nob-grid').attr('x1', x(t)).attr('x2', x(t)).attr('y1', top - 4).attr('y2', bottom);
    svg.append('text').attr('class', 'nob-tick').attr('x', x(t)).attr('y', bottom + 16).attr('text-anchor', 'middle').text(t);
  });
  svg.append('text').attr('class', 'nob-reflabel').attr('x', x(50) + 5).attr('y', 10).text('FBS average');
  const g = svg.selectAll('g.nob-row').data(items).join('g').attr('class', 'nob-row').attr('transform', (d, i) => `translate(0,${top + i * rowH})`);
  g.filter((d) => d.head).append('text').attr('class', 'nob-teamlabel').attr('x', 0).attr('y', 18).text((d) => d.head);
  const u = g.filter((d) => !d.head);
  u.append('text').attr('class', 'nob-rowlabel').attr('x', 8).attr('y', 18).text((d) => d.label);
  u.append('line').attr('x1', (d) => x(d.season)).attr('x2', (d) => x(d.today)).attr('y1', 14).attr('y2', 14).attr('stroke-width', 2).style('stroke', (d) => TEAM_COLOR(d.team));
  u.append('circle').attr('cx', (d) => x(d.season)).attr('cy', 14).attr('r', 5).attr('stroke-width', 2).style('fill', 'var(--color-panel)').style('stroke', (d) => TEAM_COLOR(d.team));
  u.append('circle').attr('cx', (d) => x(d.today)).attr('cy', 14).attr('r', 6).style('fill', (d) => TEAM_COLOR(d.team));
  u.append('text').attr('class', 'nob-val').attr('y', 18)
    .attr('x', (d) => x(d.today) + (d.today <= d.season ? -11 : 11))
    .attr('text-anchor', (d) => (d.today <= d.season ? 'end' : 'start'))
    .text((d) => d.today.toFixed(1));
  const hit = u.append('rect').attr('class', 'nob-hit').attr('x', 0).attr('y', 0).attr('width', c.w).attr('height', rowH);
  tipBind(hit, el, c.tip, (d) => [`${d.team}: ${d.label}`, `Season lineup ${d.season.toFixed(1)}`, `Today ${d.today.toFixed(1)} (${FMT.signed(d.today - d.season)})`]);
});

// ---------- legend colours, tabs, team filter, printing ----------
document.querySelectorAll('.nob-sw').forEach((s) => { s.style.background = dash.colors[Number(s.dataset.c) || 0]; });

const tabs = Array.from(document.querySelectorAll('.nob-tab'));
const sections = Array.from(document.querySelectorAll('.nob-section'));
function openTab(id, link) {
  if (!sections.some((s) => s.id === id)) return;
  sections.forEach((s) => { s.hidden = s.id !== id; });
  tabs.forEach((t) => {
    const on = t.dataset.tab === id;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    t.classList.toggle('is-on', on);
  });
  if (link) dash.setLink(id);
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => openTab(t.dataset.tab, true));
  t.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    const next = tabs[(i + (ev.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    openTab(next.dataset.tab, true);
    next.focus();
  });
});
const startAt = (location.hash || '').slice(1);
if (startAt) openTab(startAt, false);

const segButtons = Array.from(document.querySelectorAll('.nob-segbtn'));
const TEAM_TABLES = ['t_qbs', 't_rushers', 't_receivers', 't_defenders', 't_news', 't_coaching'];
segButtons.forEach((b) => b.addEventListener('click', () => {
  window.nobTeam = b.dataset.team;
  segButtons.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.team === window.nobTeam)));
  TEAM_TABLES.forEach((n) => dash.draw(n));
}));

const lineupButtons = Array.from(document.querySelectorAll('.nob-linbtn'));
lineupButtons.forEach((b) => b.addEventListener('click', () => {
  window.nobLineup = b.dataset.lineup;
  lineupButtons.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.lineup === window.nobLineup)));
  dash.draw('t_in_rates');
}));

const foldouts = Array.from(document.querySelectorAll('.nob-details'));
let openBeforePrint = null;
let hiddenBeforePrint = null;
window.addEventListener('beforeprint', () => {
  if (hiddenBeforePrint) return;
  hiddenBeforePrint = sections.map((s) => s.hidden);
  sections.forEach((s) => { s.hidden = false; });
  openBeforePrint = foldouts.map((f) => f.open);
  foldouts.forEach((f) => { f.open = true; });
});
window.addEventListener('afterprint', () => {
  if (!hiddenBeforePrint) return;
  sections.forEach((s, i) => { s.hidden = hiddenBeforePrint[i]; });
  foldouts.forEach((f, i) => { f.open = openBeforePrint[i]; });
  hiddenBeforePrint = null;
});

// shared with whatif.js
window.nob = {chartFrame, marginChart, histogram, outcomesChart, tipBind, FMT, TEAM_COLOR};
