/* Turnierlogik. Gespeichert werden nur Auslosung und Ergebnisse, alles andere wird daraus berechnet. */
(function (root) {
'use strict';
function shuffle(list, rnd = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function seeds(size) {
  let s = [1];
  while (s.length < size) { const n = s.length * 2 + 1; s = s.flatMap((x) => [x, n - x]); }
  return s;
}
const roundName = (n) => ({ 2: 'Finale', 4: 'Halbfinale', 8: 'Viertelfinale', 16: 'Achtelfinale' }[n] || 'Runde der letzten ' + n);

/* cup: {mode:'ko'|'league'|'final', players:[...], double, results:[{key,winner,first,best}], flip} */
function derive(cup) {
  const res = new Map(cup.results.map((r) => [r.key, r]));
  const mk = (key, label, a, b, extra) => {
    const r = res.get(key), m = Object.assign({ key, label, a, b, winner: null, loser: null, result: r || null }, extra);
    if (r) { m.winner = r.winner; m.loser = r.winner === a ? b : a; }
    return m;
  };
  const n = cup.players.length, matches = [];
  let rounds = [], table = null, ranking = null, final = null, third = null;

  if (cup.mode === 'ko') {
    let size = 2; while (size < n) size *= 2;
    let cur = seeds(size).map((s) => cup.players[s - 1] ?? null);   // null = Freilos
    for (let r = 0; cur.length > 1; r++) {
      const ms = [];
      for (let i = 0; i < cur.length; i += 2) {
        const [a, b] = [cur[i], cur[i + 1]], label = roundName(cur.length), key = 'k' + r + '-' + i / 2;
        ms.push(a === null || b === null ? { key, label, a: a ?? b, b: null, bye: true, winner: a ?? b, loser: null } : mk(key, label, a, b));
      }
      rounds.push({ label: roundName(cur.length), matches: ms });
      cur = ms.map((m) => m.winner ?? undefined);
    }
    final = rounds[rounds.length - 1].matches[0];
    if (n >= 4) {
      const semi = rounds[rounds.length - 2].matches;
      third = mk('t', 'Rennen um Platz 3', semi[0].loser ?? undefined, semi[1].loser ?? undefined);
    }
    rounds.slice(0, -1).forEach((r) => matches.push(...r.matches));
    if (third) matches.push(third);
    matches.push(final);
  } else {
    const p = [...cup.players]; if (p.length % 2) p.push(null);
    const legs = cup.double ? 2 : 1, half = p.length / 2;
    for (let leg = 0; leg < legs; leg++) {
      const c = [...p];
      for (let r = 0; r < c.length - 1; r++) {
        for (let i = 0; i < half; i++) {
          const a = c[i], b = c[c.length - 1 - i];
          if (a !== null && b !== null) matches.push(mk(`l${leg}-${r}-${i}`, 'Liga, Runde ' + (leg * (c.length - 1) + r + 1), a, b, leg ? { back: `l0-${r}-${i}` } : {}));
        }
        c.splice(1, 0, c.pop());
      }
    }
    const league = [...matches];
    const rows = cup.players.map((name) => {
      const mine = league.filter((m) => m.winner && (m.a === name || m.b === name));
      const best = mine.map((m) => m.result.best && m.result.best[name]).filter((x) => x != null);
      const wins = mine.filter((m) => m.winner === name).length;
      return { name, races: mine.length, wins, losses: mine.length - wins, best: best.length ? Math.min(...best) : null };
    });
    // Gleichstand: direkter Vergleich, dann beste Runde
    const duel = (x) => league.filter((m) => m.winner === x.name && rows.find((y) => y.name === m.loser).wins === x.wins).length;
    rows.forEach((x) => { x.duel = duel(x); });
    table = rows.sort((x, y) => y.wins - x.wins || y.duel - x.duel || ((x.best ?? Infinity) - (y.best ?? Infinity) || 0));
    if (league.every((m) => m.winner)) {
      if (cup.mode === 'league') ranking = table.map((x) => x.name);
      else {
        const t = table.map((x) => x.name);
        if (n >= 5) {
          const s = [mk('s0', 'Halbfinale', t[0], t[3]), mk('s1', 'Halbfinale', t[1], t[2])];
          third = mk('t', 'Rennen um Platz 3', s[0].loser ?? undefined, s[1].loser ?? undefined);
          final = mk('f', 'Finale', s[0].winner ?? undefined, s[1].winner ?? undefined);
          rounds = [{ label: 'Halbfinale', matches: s }, { label: 'Finale', matches: [final] }];
          matches.push(...s, third, final);
        } else {
          final = mk('f', 'Finale', t[0], t[1]);
          rounds = [{ label: 'Finale', matches: [final] }];
          matches.push(final);
        }
      }
    }
  }
  if (final && final.winner && (!third || third.winner)) {
    ranking = [final.winner, final.loser];
    if (third) ranking.push(third.winner, third.loser);
    else if (table) ranking.push(...table.map((x) => x.name).filter((x) => !ranking.includes(x)));
    else if (n === 3) ranking.push(cup.players.find((x) => !ranking.includes(x)));
  }
  const open = matches.filter((m) => !m.winner);
  const next = open.find((m) => m.a && m.b) || null;
  return { matches, rounds, third, table, next, ranking, left: open.length + (cup.mode === 'final' && !final ? (n >= 5 ? 4 : 1) : 0) };
}
/* Wer bekommt den ersten Regler? Ausgeglichen verteilt, im Rückspiel getauscht. */
function lineup(cup, m) {
  const back = m.back && cup.results.find((r) => r.key === m.back && r.first);
  let first;
  if (back) first = back.first === m.a ? m.b : m.a;
  else {
    const bias = (x) => cup.results.reduce((s, r) => s + (r.first === x ? 1 : r.second === x ? -1 : 0), 0);
    first = bias(m.a) <= bias(m.b) ? m.a : m.b;
  }
  if (cup.flip === m.key) first = first === m.a ? m.b : m.a;
  return [first, first === m.a ? m.b : m.a];
}
const api = { shuffle, derive, lineup };
if (typeof module !== 'undefined') module.exports = api; else root.Cup = api;
})(this);
