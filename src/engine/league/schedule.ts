import type { Rng } from '../rng';
import type { Fixture } from '../types';

export interface Pairing {
  round: number;
  homeId: number;
  awayId: number;
}

/**
 * Double round robin ("girone all'italiana andata e ritorno") with the circle
 * method. The first half is generated with alternating home/away for the
 * fixed team and the rotating pairs; the second half repeats it with home and
 * away swapped. Team order is shuffled so the calendar changes with the seed.
 */
export function doubleRoundRobin(teamIds: number[], rng: Rng): Pairing[] {
  const teams = rng.shuffle(teamIds);
  if (teams.length % 2 === 1) teams.push(-1); // bye (not used with 20 teams)
  const n = teams.length;
  const rounds = n - 1;
  const half: Pairing[] = [];
  const rot = teams.slice(1);

  for (let r = 0; r < rounds; r++) {
    const current = [teams[0], ...rot];
    for (let i = 0; i < n / 2; i++) {
      const a = current[i];
      const b = current[n - 1 - i];
      if (a === -1 || b === -1) continue;
      // Alternate venues: the fixed team switches every round; for the other
      // pairs the venue depends on the pair index parity, and since rotating
      // teams move one position per round their venue alternates too.
      const aHome = i === 0 ? r % 2 === 0 : i % 2 === 1;
      half.push({ round: r + 1, homeId: aHome ? a : b, awayId: aHome ? b : a });
    }
    rot.unshift(rot.pop()!);
  }
  const second = half.map((p) => ({ round: p.round + rounds, homeId: p.awayId, awayId: p.homeId }));
  return [...half, ...second];
}

/** Round robin with `cycles` meetings per pair (2 = home and away, 4 = twice each). */
export function roundRobin(teamIds: number[], rng: Rng, cycles: number): Pairing[] {
  const first = doubleRoundRobin(teamIds, rng);
  if (cycles <= 2) return first;
  const per = first.reduce((m, p) => Math.max(m, p.round), 0);
  const second = doubleRoundRobin(teamIds, rng).map((p) => ({ ...p, round: p.round + per }));
  return [...first, ...second];
}

export function buildFixtures(
  pairings: Pairing[],
  competitionId: string,
  season: number,
  firstId: number,
  dayOf: (round: number) => number = (r) => r,
): Fixture[] {
  return pairings
    .slice()
    .sort((a, b) => a.round - b.round)
    .map((p, i) => ({
      id: firstId + i,
      competitionId,
      season,
      round: p.round,
      day: dayOf(p.round),
      homeId: p.homeId,
      awayId: p.awayId,
      result: null,
    }));
}
