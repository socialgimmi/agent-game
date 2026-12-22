import type { Fixture, StandingRow, Team } from '../types';

const FORM_LENGTH = 5;

function emptyRow(teamId: number): StandingRow {
  return { teamId, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0, form: [] };
}

/**
 * League table from played fixtures of one competition and season.
 * Order: points, goal difference, goals scored, wins, then name.
 * (Head-to-head is not used in this version.)
 */
export function computeStandings(teams: Team[], fixtures: Fixture[], competitionId: string, season: number): StandingRow[] {
  const rows = new Map<number, StandingRow>();
  const relevant = fixtures.filter((f) => f.competitionId === competitionId && f.season === season);
  for (const f of relevant) {
    if (!rows.has(f.homeId)) rows.set(f.homeId, emptyRow(f.homeId));
    if (!rows.has(f.awayId)) rows.set(f.awayId, emptyRow(f.awayId));
  }
  const played = relevant.filter((f) => f.result !== null).sort((a, b) => a.round - b.round || a.id - b.id);
  for (const f of played) {
    const { homeGoals: hg, awayGoals: ag } = f.result!;
    const h = rows.get(f.homeId)!;
    const a = rows.get(f.awayId)!;
    h.played++;
    a.played++;
    h.goalsFor += hg;
    h.goalsAgainst += ag;
    a.goalsFor += ag;
    a.goalsAgainst += hg;
    if (hg > ag) {
      h.won++;
      a.lost++;
      h.points += 3;
      h.form.push('W');
      a.form.push('L');
    } else if (hg < ag) {
      a.won++;
      h.lost++;
      a.points += 3;
      h.form.push('L');
      a.form.push('W');
    } else {
      h.drawn++;
      a.drawn++;
      h.points++;
      a.points++;
      h.form.push('D');
      a.form.push('D');
    }
  }
  const nameOf = new Map(teams.map((t) => [t.id, t.name]));
  const table = [...rows.values()];
  for (const r of table) r.form = r.form.slice(-FORM_LENGTH);
  return table.sort(
    (x, y) =>
      y.points - x.points ||
      y.goalsFor - y.goalsAgainst - (x.goalsFor - x.goalsAgainst) ||
      y.goalsFor - x.goalsFor ||
      y.won - x.won ||
      (nameOf.get(x.teamId) ?? '').localeCompare(nameOf.get(y.teamId) ?? ''),
  );
}
