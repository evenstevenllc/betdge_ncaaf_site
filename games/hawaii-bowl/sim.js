// Browser port of the Python simulator (engine + cfb_game.py). Same model, same inputs (the sim_config source);
// it exists so the What-if tab can rerun the game with changed inputs.
(() => {
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const logit = (p) => Math.log(p / (1 - p));
  const invLogit = (x) => 1 / (1 + Math.exp(-x));
  const shrink = (s, n, prior, k) => (s + prior * k) / (n + k);

  function makeRng(seed) {
    let a = seed >>> 0;
    let spare = null;
    const u = () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const gauss = (m, s) => {
      if (spare !== null) { const z = spare; spare = null; return m + s * z; }
      let x; let y; let r;
      do { x = 2 * u() - 1; y = 2 * u() - 1; r = x * x + y * y; } while (r >= 1 || r === 0);
      const f = Math.sqrt(-2 * Math.log(r) / r);
      spare = y * f;
      return m + s * x * f;
    };
    return {u, gauss, expo: (mean) => -mean * Math.log(1 - u()), int: (n) => Math.floor(u() * n),
      save: () => [a, spare], load: (s) => { a = s[0]; spare = s[1]; }};
  }

  // ---------- ratings layer ----------
  function seasonUnits(cfg, t) {
    const o = t.off; const d = t.deff; const F = cfg.FBS;
    const nsAtt = o.rush_att - o.sacks;
    const nsYds = o.rush_yds + o.sack_yds;
    const dropbacks = (o.att + o.sacks) / (1 - t.scramble);
    const nScr = dropbacks * t.scramble;
    const off = {
      ypc: (nsYds - nScr * t.scr_ypc) / (nsAtt - nScr),
      comp: o.comp / o.att, ypcmp: o.yds / o.comp,
      intr: shrink(o.ints, o.att, F.intr, 200),
      sack: o.sacks / dropbacks, scramble: t.scramble, scr_ypc: t.scr_ypc,
      fum: shrink(o.fum_lost, o.rush_att + o.comp, F.fum, 1500),
      pass_rate: dropbacks / o.plays,
    };
    const deff = {
      ypc: (d.rush_yds + d.sack_yds) / (d.rush_att - d.sacks),
      comp: d.comp / d.att, ypcmp: d.yds / d.comp,
      intr: shrink(d.ints, d.att, F.intr, 400),
      sack: d.sacks / (d.att + d.sacks),
      fum: shrink(d.fum_rec, d.rush_att + d.comp, F.fum, 1500),
    };
    return {off, deff};
  }

  const QB_KEYS = ['comp', 'ypcmp', 'intr', 'sack', 'scramble', 'scr_ypc'];

  // Everything about a run that does not change from game to game.
  function prepare(cfg, o) {
    return [cfg.A, cfg.B].map((t, idx) => {
      const su = seasonUnits(cfg, t);
      if (t.pass_rate_today) su.off.pass_rate = t.pass_rate_today;
      const src = t.qb_today || [Object.assign({share: 1}, su.off, {scramble: t.scramble, scr_ypc: t.scr_ypc})];
      const qbs = src.map((q) => { const out = {}; QB_KEYS.forEach((k) => { out[k] = q[k]; }); return [q.share, out]; });
      const outProb = t.absences.map((a) => { const v = o.out[a.key]; return typeof v === 'number' ? 1 - v : v === true ? 0 : v === false ? 1 : 1 - a.p_play; });
      const imp = t.absences.map((a) => (o.imp && typeof o.imp[a.key] === 'number' ? o.imp[a.key] : 100) / 100);
      return {t, su, qbs, outProb, imp, tw: o.tweak[idx], qbp: o.qbp[idx] / 100};
    });
  }

  // One team for one game: draws which unresolved players sit, then applies each absence's effects.
  function buildTeam(P, r) {
    const t = P.t;
    const off = Object.assign({}, P.su.off); const deff = Object.assign({}, P.su.deff);
    const qbs = P.qbs.map(([share, q]) => [share, Object.assign({}, q)]);
    if (P.qbp && t.qb_prior && !t.qb_prior.key) qbs.forEach((e) => Object.keys(t.qb_prior.to).forEach((f) => { e[1][f] += P.qbp * (t.qb_prior.to[f] - e[1][f]); }));
    t.absences.forEach((a, i) => {
      const p = P.outProb[i];
      const out = p >= 1 ? true : p <= 0 ? false : r.u() < p;
      if (!out) return;
      a.effects.forEach(([path, op, v]) => {
        const dot = path.indexOf('.');
        const unit = path.slice(0, dot); const field = path.slice(dot + 1);
        const targets = unit === 'qb' ? qbs.map((e) => e[1]) : [unit === 'off' ? off : deff];
        // a replacement quarterback's line can be moved toward his career level
        const prior = unit === 'qb' && op === '=' && P.qbp && t.qb_prior && t.qb_prior.key === a.key ? t.qb_prior.to : null;
        const val = prior && typeof prior[field] === 'number' ? v + P.qbp * (prior[field] - v) : v;
        const k = P.imp[i];
        targets.forEach((d) => { if (op === '+') d[field] += val * k; else if (op === '*') d[field] *= 1 + (val - 1) * k; else d[field] = val; });
      });
    });
    const tw = P.tw;
    off.ypc *= 1 + tw.rushO / 100;
    deff.ypc *= 1 - tw.rushD / 100;
    deff.ypcmp *= 1 - tw.passD / 100;
    qbs.forEach((e) => { e[1].ypcmp *= 1 + tw.passO / 100; });
    off.qbs = qbs;
    return {off, deff, rz_off: t.rz_off || 1, rz_def: t.rz_def || 1, punt_net: t.punt_net, xp: t.xp, go: t.go || 1, eng: t.eng || {}};
  }

  function matchup(cfg, oT, dT, eff) {
    const F = cfg.FBS; const o = oT.off; const d = dT.deff;
    const le = 2.0 * Math.log(eff);
    const qbs = o.qbs.map(([share, q]) => [share, {
      comp: invLogit(logit(q.comp) + logit(d.comp) - logit(F.comp) + le),
      ypcmp: q.ypcmp * d.ypcmp / F.ypcmp * eff,
      intr: q.intr * d.intr / F.intr,
      sack: q.sack * d.sack / F.sack,
      scramble: q.scramble, scr_ypc: q.scr_ypc * eff,
    }]);
    return {ypc: o.ypc * d.ypc / F.ypc * eff, fum: o.fum * d.fum / F.fum, pass_rate: o.pass_rate, qbs,
      rz: oT.rz_off * dT.rz_def, punt_net: oT.punt_net, xp: oT.xp, go: oT.go, ...(oT.eng || {})};
  }

  // ---------- one game ----------
  // log (optional array) receives one entry per event so a single game can be replayed on a field.
  function playGame(m, r, E, tempo, log) {
    const score = [0, 0];
    let lastType = '';
    const st = [0, 1].map(() => ({plays: 0, rush: 0, rush_yds: 0, att: 0, comp: 0, pass_yds: 0, sacks: 0, to: 0, td: 0, fg: 0}));
    const PEN = ((m[0].pen || 1) + (m[1].pen || 1)) / 2;      // penalty rate for this game, relative to the base
    const runYards = (mean, sg) => { const sd = sg || E.RUN_SIGMA; return Math.round((mean * E.RUN_CAL + E.RUN_SHIFT) / Math.exp(sd * sd / 2) * Math.exp(r.gauss(0, sd)) - E.RUN_SHIFT); };
    const catchYards = (mean, sg) => { const sd = sg || E.CMP_SIGMA; return Math.round((mean * E.CMP_CAL + E.CMP_SHIFT) / Math.exp(sd * sd / 2) * Math.exp(r.gauss(0, sd)) - E.CMP_SHIFT); };
    const pickQb = (pos) => {
      const qbs = m[pos].qbs;
      if (qbs.length === 1) return qbs[0][1];
      const x = r.u(); let acc = 0;
      for (let i = 0; i < qbs.length; i++) { acc += qbs[i][0]; if (x < acc) return qbs[i][1]; }
      return qbs[qbs.length - 1][1];
    };
    // returns [kind, yards, clockRuns]; kind: 0 gain, 1 incomplete, 2 interception, 3 fumble lost
    const play = (pos, ytg, dist, pPass, qb) => {
      const mm = m[pos]; const s = st[pos];
      s.plays += 1;
      const rzRun = ytg <= 5 ? E.RZ_RUN : 1;
      const fin = ytg <= 20 ? mm.rz : 1;
      if (r.u() < pPass) {
        let x = r.u();
        if (x < qb.sack) {
          const loss = Math.round(3 + r.expo(4));
          lastType = 'sack';
          s.sacks += 1; s.rush += 1; s.rush_yds -= loss;
          return [r.u() < E.SACK_FUM ? 3 : 0, -loss, true];
        }
        if (x < qb.sack + qb.scramble) {
          const y = Math.min(runYards(qb.scr_ypc, mm.run_sigma), ytg);
          lastType = 'scramble';
          s.rush += 1; s.rush_yds += y;
          return [r.u() < mm.fum * E.FUM_CAL ? 3 : 0, y, true];
        }
        s.att += 1;
        lastType = 'pass';
        const longY = dist >= 8 ? 1.10 : 0.95;
        x = r.u();
        if (x < qb.intr * longY) return [2, 0, false];
        const comp = Math.min(0.92, qb.comp * (ytg <= 10 ? E.RZ_COMP : 1) * fin);
        if (x < qb.intr * longY + comp) {
          const y = Math.min(catchYards(qb.ypcmp, mm.cmp_sigma), ytg);
          s.comp += 1; s.pass_yds += y;
          return [r.u() < mm.fum * E.FUM_CAL ? 3 : 0, y, true];
        }
        return [1, 0, false];
      }
      const y = Math.min(runYards(mm.ypc * (dist <= 2 ? E.SHORT_RUN : 1) * rzRun * fin, mm.run_sigma), ytg);
      lastType = 'run';
      s.rush += 1; s.rush_yds += y;
      return [r.u() < mm.fum * E.FUM_CAL ? 3 : 0, y, true];
    };
    const passProb = (pos, down, dist, diff, clock, half) => {
      let p = m[pos].pass_rate;
      if (down === 1) p -= 0.05;
      else if (down === 2) p += dist >= 8 ? 0.10 : dist <= 2 ? -0.10 : 0;
      else p += dist >= 7 ? 0.35 : dist >= 3 ? 0.15 : -0.25;
      if (half === 2 && clock <= 900) {
        if (diff <= -9) p += 0.25;
        else if (diff >= 9) p -= 0.20;
        else if (diff < 0 && clock <= 240) p += 0.25;
        else if (diff > 0 && clock <= 300) p -= 0.20;
      }
      if (half === 1 && clock <= 120) p += 0.20;
      return clamp(p, 0.05, 0.95);
    };
    const fgGood = (ytg, pos) => { const k = (pos != null && m[pos].fg_mult) || 1; const pr = k / (1 + Math.exp((ytg + 17 - (E.FG_MID || 51)) / (E.FG_SCALE || 6.5))); return r.u() < (k === 1 ? pr : Math.min(0.99, pr)); };
    const fourth = (pos, ytg, dist, diff, clock, half) => {
      const x = r.u();
      const g = m[pos].go;
      if (half === 2 && clock <= 300 && diff < 0) {
        if (diff >= -3 && ytg <= 37) return 'fg';
        if (clock <= 180 || ytg <= 60 || dist <= 4) return 'go';
      }
      if (half === 2 && clock <= 1200 && diff <= -14 && dist <= 5 && ytg <= 65) return 'go';
      // ENGINE2: by field position, then by distance, the chance an average team goes for it
      const T = E.GO_TABLE || [[35, [[1, 0.55], [2, 0.30]], 'fg'], [45, [[3, 0.70], [6, 0.30]], 'punt'], [60, [[1, 0.60], [2, 0.35], [4, 0.10]], 'punt'], [80, [[1, 0.25]], 'punt']];
      const gg = (E.GO_BASE || 1) * g, th = m[pos].go_odds;      // th: this team on 4th and 1-4 against an average team, as an odds factor
      for (const [ymax, steps, alt] of T) {
        if (ytg <= ymax) {
          for (const [dmax, p0] of steps) if (dist <= dmax) {
            if (th == null) return x < Math.min(0.95, p0 * gg) ? 'go' : alt;
            const kf = m[pos].fg_mult || 1; let pGo = p0;
            if (ytg >= 21 && ytg <= 35 && kf !== 1) {      // a 38-52 yard field goal is the other choice: the weaker the kicker, the more a team goes
              const f = Math.exp((dist <= 5 ? (E.GO_K_SHORT || 0) : (E.GO_K_LONG || 0)) * (kf - 1)); pGo = pGo * f / (1 - pGo + pGo * f);
            }
            if (dist <= 4) pGo = pGo * th / (1 - pGo + pGo * th);      // the team's own habit; 4th and 5+ has none
            if (x < Math.min(0.99, pGo * gg)) return 'go';
            const kick = ytg + 17;                          // not going: kick or punt, by distance and kicker
            if (kick <= 44) return 'fg';
            if (kick >= 64) return 'punt';
            return r.u() < 1 / (1 + Math.exp((kick - (E.KICK_MID || 53.8) - (E.KICK_K || 0) * (kf - 1)) / (E.KICK_SCALE || 1.27))) ? 'fg' : 'punt';
          }
          return alt;
        }
      }
      return 'punt';
    };
    const afterTd = (pos, clock, half, why) => {
      const before = score[pos];
      score[pos] += 6; st[pos].td += 1;
      const diff = score[pos] - score[1 - pos];
      const two = half === 2 && clock <= 900 && [-10, -5, -2, 1, 5, 12].indexOf(diff) >= 0;
      if (two) { if (r.u() < 0.42) score[pos] += 2; } else if (r.u() < m[pos].xp) score[pos] += 1;
      if (log) log.push(['T', pos, score[pos] - before, why, half, clock]);
    };
    // returns [receiving team, ytg, seconds used]
    const kickoff = (kicker, clock, half) => {
      const rec = 1 - kicker;
      const diff = score[kicker] - score[rec];
      if (half === 2 && clock <= 240 && diff >= -16 && diff < 0) return r.u() < 0.15 ? [kicker, 53, 3] : [rec, 52, 3];
      if (r.u() < (m[kicker].touchback != null ? m[kicker].touchback : (E.TOUCHBACK || 0.55))) return [rec, 75, 0];
      if (r.u() < (E.KR_TD != null ? E.KR_TD : 0.006)) { score[rec] += 7; if (log) log.push(['T', rec, 7, 'kr', half, clock]); return kickoff(rec, clock, half); }
      return [rec, Math.round(100 - clamp(r.gauss(25.5, 8), 8, 60)), 6];
    };
    const punt = (pos, ytg) => {
      const net = Math.max(5, r.gauss(m[pos].punt_net, 10));
      const land = ytg - net;
      if (land <= 0) return r.u() < 0.5 ? 80 : Math.floor(100 - (4 + 8 * r.u()));
      return Math.round(Math.min(99, 100 - land));
    };

    const first = r.int(2);
    for (let half = 1; half <= 2; half++) {
      let clock = 1800;
      let k = kickoff(half === 2 ? first : 1 - first, clock, half);
      let pos = k[0]; let ytg = k[1]; clock -= k[2];
      let down = 1; let dist = 10; let newDrive = true; let qb = null;
      while (clock > 0) {
        if (newDrive) { qb = pickQb(pos); newDrive = false; dist = Math.min(10, ytg); if (log) log.push(['D', pos, ytg, half, clock]); }
        const diff = score[pos] - score[1 - pos];
        if (half === 2 && diff > 0 && clock <= 30 * (4 - down)) { if (log) log.push(['E', pos]); break; }
        if (clock <= 16 && ytg <= 35 && (half === 1 || (diff >= -3 && diff <= 0))) {
          const good = fgGood(ytg, pos);
          if (good) { score[pos] += 3; st[pos].fg += 1; }
          if (log) log.push(['F', pos, ytg, good, half, clock]);
          break;
        }
        const x = r.u();
        if (x < 0.030 * PEN) { const pen = Math.min(5, Math.floor((100 - ytg) / 2)); ytg += pen; dist += pen; if (log) log.push(['X', pos, -pen, ytg]); continue; }
        if (x < 0.045 * PEN) { const pen = Math.min(10, Math.floor((100 - ytg) / 2)); ytg += pen; dist += pen; clock -= 8; if (log) log.push(['X', pos, -pen, ytg]); continue; }
        if (x < 0.080 * PEN) {
          const was = ytg;
          if (r.u() < 0.5) {
            const pen = Math.min(5, Math.floor(ytg / 2));
            ytg -= pen; dist -= pen;
            if (dist <= 0) { down = 1; dist = Math.min(10, ytg); }
          } else {
            ytg -= Math.min(15, Math.floor(ytg / 2));
            down = 1; dist = Math.min(10, ytg);
          }
          clock -= 6;
          if (log) log.push(['X', pos, was - ytg, ytg]);
          continue;
        }
        if (down === 4) {
          const choice = fourth(pos, ytg, dist, diff, clock, half);
          if (choice === 'fg') {
            clock -= 5;
            const good = fgGood(ytg, pos);
            if (log) log.push(['F', pos, ytg, good, half, clock]);
            if (good) {
              score[pos] += 3; st[pos].fg += 1;
              k = kickoff(pos, clock, half); pos = k[0]; ytg = k[1]; clock -= k[2];
            } else { pos = 1 - pos; ytg = 100 - Math.max(ytg, 20); }
            down = 1; newDrive = true;
            continue;
          }
          if (choice === 'punt') {
            clock -= 8;
            if (log) log.push(['P', pos, ytg]);
            if (E.PUNT_TD && r.u() < E.PUNT_TD) {          // returned or blocked for a touchdown
              afterTd(1 - pos, clock, half, 'punt');
              k = kickoff(1 - pos, clock, half); pos = k[0]; ytg = k[1]; clock -= k[2];
              down = 1; newDrive = true;
              continue;
            }
            ytg = punt(pos, ytg);
            pos = 1 - pos; down = 1; newDrive = true;
            continue;
          }
        }
        const res = play(pos, ytg, dist, passProb(pos, down, dist, diff, clock, half), qb);
        const kind = res[0]; const yards = res[1];
        const hurry = (clock <= 120 && (half === 1 || diff <= 0)) || (half === 2 && clock <= 300 && diff < 0);
        const milk = half === 2 && clock <= 360 && diff > 0;
        clock -= !res[2] ? 6 : hurry ? 15 : milk ? 40 : tempo * (m[pos].tempo_k || 1);
        if (log) log.push(['S', pos, down, dist, ytg, lastType, yards, kind, half, clock]);
        if (kind === 2) {
          st[pos].to += 1;
          const air = Math.min(ytg, Math.max(0, r.gauss(12, 8)));
          const spot = ytg - air;
          const nw = spot <= 0 ? 80 : 100 - spot - r.expo(9);
          if (nw <= 0 || r.u() < (E.PICK6 != null ? E.PICK6 : 0.03)) {
            afterTd(1 - pos, clock, half, 'int');
            k = kickoff(1 - pos, clock, half); pos = k[0]; ytg = k[1]; clock -= k[2];
          } else { pos = 1 - pos; ytg = Math.round(Math.min(99, nw)); }
          down = 1; newDrive = true;
          continue;
        }
        ytg -= yards;
        if (kind === 3) {
          st[pos].to += 1;
          ytg = clamp(ytg, 1, 99);
          if (r.u() < (E.FUM6 != null ? E.FUM6 : 0.04)) {
            afterTd(1 - pos, clock, half, 'fum');
            k = kickoff(1 - pos, clock, half); pos = k[0]; ytg = k[1]; clock -= k[2];
          } else { pos = 1 - pos; ytg = 100 - ytg; }
          down = 1; newDrive = true;
          continue;
        }
        if (ytg <= 0) {
          afterTd(pos, clock, half, 'off');
          k = kickoff(pos, clock, half); pos = k[0]; ytg = k[1]; clock -= k[2];
          down = 1; newDrive = true;
          continue;
        }
        if (ytg >= 100) { score[1 - pos] += 2; if (log) log.push(['Y', pos, half, clock]); pos = 1 - pos; ytg = 65; down = 1; newDrive = true; continue; }
        dist -= yards;
        if (dist <= 0) { down = 1; dist = Math.min(10, ytg); } else {
          down += 1;
          if (down > 4) { if (log) log.push(['W', pos]); pos = 1 - pos; ytg = 100 - ytg; down = 1; newDrive = true; }
        }
      }
      if (log) log.push(['H', half]);
    }
    // overtime
    let ot = 0;
    const otDrive = (pos, need, period) => {
      let ytg = 25; let down = 1; let dist = 10;
      const qb = pickQb(pos);
      for (;;) {
        if (down === 4) {
          const mustTd = need !== null && need > 3;
          if (!mustTd && !(dist <= 1 && r.u() < 0.3)) return fgGood(ytg, pos) ? 3 : 0;
        }
        const res = play(pos, ytg, dist, passProb(pos, down, dist, 0, 1800, 1), qb);
        if (res[0] >= 2) return 0;
        ytg -= res[1];
        if (ytg <= 0) return period >= 2 ? 6 + (r.u() < 0.42 ? 2 : 0) : 6 + (r.u() < m[pos].xp ? 1 : 0);
        if (ytg >= 100) return 0;
        dist -= res[1];
        if (dist <= 0) { down = 1; dist = Math.min(10, ytg); } else { down += 1; if (down > 4) return 0; }
      }
    };
    if (score[0] === score[1]) {
      const firstOt = r.int(2);
      while (score[0] === score[1]) {
        ot += 1;
        const a = ot % 2 ? firstOt : 1 - firstOt;
        const b = 1 - a;
        let pa; let pb;
        if (ot >= 3) { pa = r.u() < 0.42 ? 2 : 0; pb = r.u() < 0.42 ? 2 : 0; } else { pa = otDrive(a, null, ot); pb = otDrive(b, pa, ot); }
        score[a] += pa; score[b] += pb;
        if (log) log.push(['O', ot, a, pa, b, pb]);
      }
    }
    return {score, st, ot};
  }

  // ---------- Monte Carlo ----------
  function start(cfg, o, n, seed) {
    const r = makeRng(seed);
    const P = prepare(cfg, o);
    const E = cfg.ENGINE; const A = cfg.ASSUME;
    const pc = (x) => x / 100;
    const u = (x, y) => (x.pts_off || 1) * (y.pts_def || 1);
    // blowout trim and recent form: multipliers on a team's offense and on what its defense allows
    const unit = (t, i) => {
      const tw = pc(o.trim[i]); const fw = pc(o.form[i]); const tr = t.trim || {}; const rc = t.recent || {};
      const f = (k) => (1 + tw * ((tr[k] || 1) - 1)) * (1 + fw * ((rc[k] || 1) - 1));
      return {off: f('off'), deff: f('deff')};
    };
    const ua = unit(cfg.A, 0); const ub = unit(cfg.B, 1);
    const effA = (1 + pc(o.site)) * (1 + pc(o.sos[0])) * (1 - pc(o.sos[1])) * (1 + pc(o.coach[0])) * (1 - pc(o.coach[1])) * u(cfg.A, cfg.B) * ua.off * ub.deff;
    const effB = (1 - pc(o.site)) * (1 - pc(o.sos[0])) * (1 + pc(o.sos[1])) * (1 - pc(o.coach[0])) * (1 + pc(o.coach[1])) * u(cfg.B, cfg.A) * ub.off * ua.deff;
    const swing = pc(o.swing);
    const acc = {n, done: 0, margin: new Int16Array(n), total: new Int16Array(n), pts: [0, 0], ot: 0,
      yds: [new Int16Array(n), new Int16Array(n)], seeds: new Array(n),
      st: [0, 1].map(() => ({plays: 0, rush: 0, rush_yds: 0, att: 0, comp: 0, pass_yds: 0, sacks: 0, to: 0, td: 0, fg: 0}))};
    const oneGame = (rr, log) => {
      const ta = buildTeam(P[0], rr); const tb = buildTeam(P[1], rr);
      const m = [matchup(cfg, ta, tb, Math.exp(rr.gauss(0, swing)) * effA),
        matchup(cfg, tb, ta, Math.exp(rr.gauss(0, swing)) * effB)];
      return playGame(m, rr, E, o.tempo, log);
    };
    // Play game i again, this time keeping every play.
    acc.replay = (i) => {
      const rr = makeRng(0);
      rr.load(acc.seeds[i]);
      const log = [];
      const g = oneGame(rr, log);
      return {score: g.score, ot: g.ot, log};
    };
    acc.step = (count) => {
      const end = Math.min(n, acc.done + count);
      for (let i = acc.done; i < end; i++) {
        acc.seeds[i] = r.save();
        const g = oneGame(r, null);
        acc.yds[0][i] = g.st[0].rush_yds + g.st[0].pass_yds;
        acc.yds[1][i] = g.st[1].rush_yds + g.st[1].pass_yds;
        acc.margin[i] = g.score[0] - g.score[1];
        acc.total[i] = g.score[0] + g.score[1];
        acc.pts[0] += g.score[0]; acc.pts[1] += g.score[1];
        if (g.ot) acc.ot += 1;
        for (let t = 0; t < 2; t++) { const a = acc.st[t]; const b = g.st[t]; Object.keys(a).forEach((k) => { a[k] += b[k]; }); }
      }
      acc.done = end;
      return acc.done >= n;
    };
    return acc;
  }

  function summarize(acc) {
    const n = acc.done;
    const mean = (arr) => { let s = 0; for (let i = 0; i < n; i++) s += arr[i]; return s / n; };
    const median = (arr) => { const c = Array.from(arr.subarray(0, n)).sort((a, b) => a - b); return n % 2 ? c[(n - 1) / 2] : (c[n / 2 - 1] + c[n / 2]) / 2; };
    let wins = 0;
    for (let i = 0; i < n; i++) if (acc.margin[i] > 0) wins += 1;
    const team = (i) => { const s = acc.st[i]; const out = {pts: acc.pts[i] / n}; Object.keys(s).forEach((k) => { out[k] = s[k] / n; }); out.yards = out.rush_yds + out.pass_yds; return out; };
    return {n, win: 100 * wins / n, aPts: acc.pts[0] / n, bPts: acc.pts[1] / n,
      marginMean: mean(acc.margin), marginMedian: median(acc.margin), totalMean: mean(acc.total), totalMedian: median(acc.total),
      ot: 100 * acc.ot / n, margin: acc.margin.subarray(0, n), total: acc.total.subarray(0, n), a: team(0), b: team(1), acc};
  }

  function defaults(cfg) {
    const A = cfg.ASSUME;
    const out = {};
    [cfg.A, cfg.B].forEach((t) => t.absences.forEach((a) => { out[a.key] = a.p_play; }));
    const zero = () => ({rushO: 0, passO: 0, rushD: 0, passD: 0});
    const imp = {};
    Object.keys(out).forEach((k) => { imp[k] = 100; });
    const pair = (k, scale) => [(A[k + '_a'] || 0) * scale, (A[k + '_b'] || 0) * scale];
    return {out, imp, sos: pair('sos_pct', 1), coach: pair('coach_pct', 1), trim: pair('trim', 100), form: pair('form', 100), qbp: pair('qbp', 100),
      site: A.site_pct_a || 0, swing: Math.round(A.form_sd * 1000) / 10, tempo: cfg.ENGINE.TEMPO, tweak: [zero(), zero()]};
  }

  // Most common final scores, each with the game closest to average yardage.
  function commonScores(res, top) {
    const n = res.n; const acc = res.acc;
    const groups = new Map();
    for (let i = 0; i < n; i++) {
      const a = (res.total[i] + res.margin[i]) / 2;
      const key = a * 1000 + (res.total[i] - a);
      const dist = Math.abs(acc.yds[0][i] - res.a.yards) + Math.abs(acc.yds[1][i] - res.b.yards);
      const g = groups.get(key);
      if (!g) groups.set(key, {a, b: res.total[i] - a, count: 1, game: i, dist});
      else { g.count += 1; if (dist < g.dist) { g.dist = dist; g.game = i; } }
    }
    return Array.from(groups.values()).sort((x, y) => y.count - x.count).slice(0, top)
      .map((g) => ({a: g.a, b: g.b, pct: 100 * g.count / n, game: g.game}));
  }

  // Turn one game's event log into drives. Positions are yards from the offense's target goal line.
  function drivesFrom(log) {
    const rows = []; const sc = [0, 0];
    const line = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
    const qtr = (half, clock) => (half === 1 ? (clock > 900 ? 0 : 1) : (clock > 900 ? 2 : 3));
    const addPts = (team, pts, half, clock) => { sc[team] += pts; line[team][qtr(half, clock)] += pts; };
    let d = null;
    log.forEach((e) => {
      const k = e[0];
      if (k === 'D') {
        if (d && !d.result) d.result = 'End';
        d = {team: e[1], start: e[2], end: e[2], half: e[3], clock: e[4], plays: [], result: '', score: null};
        rows.push(d);
      } else if (k === 'S') {
        d.plays.push({down: e[2], dist: e[3], from: e[4], to: Math.max(0, Math.min(100, e[4] - e[6])), type: e[5], yards: e[6], kind: e[7]});
        d.end = Math.max(0, Math.min(100, e[4] - e[6]));
        if (e[7] === 2) d.result = 'INT';
        if (e[7] === 3) d.result = 'Fumble';
      } else if (k === 'X') {
        d.plays.push({pen: true, yards: e[2], from: e[3] + e[2], to: e[3]});
        d.end = e[3];
      } else if (k === 'F') {
        d.result = e[3] ? 'FG' : 'Missed FG';
        d.kick = e[2] + 17;
        if (e[3]) { addPts(e[1], 3, e[4], e[5]); d.score = sc.slice(); }
      } else if (k === 'P') { d.result = 'Punt';
      } else if (k === 'W') { d.result = 'Downs';
      } else if (k === 'E') { d.result = 'End';
      } else if (k === 'Y') { d.result = 'Safety'; addPts(1 - e[1], 2, e[2], e[3]); d.score = sc.slice();
      } else if (k === 'T') {
        addPts(e[1], e[2], e[4], e[5]);
        if (e[3] === 'off') { d.result = 'TD'; d.end = 0; d.score = sc.slice(); } else if (e[3] === 'kr') {
          rows.push({note: 'Kick return TD', team: e[1], half: e[4], clock: e[5], score: sc.slice()});
        } else { d.result += ', returned for TD'; d.score = sc.slice(); }
      } else if (k === 'H') { if (d && !d.result) d.result = e[1] === 1 ? 'Half' : 'End'; d = null;
      } else if (k === 'O') {
        sc[e[2]] += e[3]; sc[e[4]] += e[5]; line[e[2]][4] += e[3]; line[e[4]][4] += e[5];
        rows.push({note: 'OT ' + e[1], ot: [e[2], e[3], e[4], e[5]], score: sc.slice()});
      }
    });
    return {rows, line, score: sc};
  }

  window.nobSim = {start, summarize, defaults, commonScores, drivesFrom};
})();
