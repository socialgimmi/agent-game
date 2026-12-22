import { GENERATION, LEAGUE, YOUTH } from '../config';
import { valueFactor, wageFactor } from '../leagues/economy';
import { GROUP_LABELS, LEAGUES, type LeagueDef } from '../leagues/leagues';
import { boardWageBudget, initialFinances } from '../finance/finance';
import { makeYouthPlayer } from '../youth/intake';
import { FORMATIONS } from '../formations';
import { roundMoney } from '../ratings';
import { squadPosition } from '../positions';
import { Rng } from '../rng';
import { ROLES, type Player, type Role, type Team } from '../types';
import { generatePlayer, randomAge } from './player';
import { CLUB_DATA } from './clubs';

export interface World {
  teams: Team[];
  players: Record<number, Player>;
  nextPlayerId: number;
  season: number;
  /** RNG state after generation, to continue the same random stream. */
  rng: Rng;
}

/** Number of players per role for one squad, within min/max roster size. */
export function squadSizes(rng: Rng): Record<Role, number> {
  for (;;) {
    const sizes = {} as Record<Role, number>;
    let total = 0;
    for (const role of ROLES) {
      const v = GENERATION.rosterVariation[role];
      sizes[role] = GENERATION.rosterTemplate[role] + rng.int(-v, v);
      total += sizes[role];
    }
    if (total >= GENERATION.minRoster && total <= GENERATION.maxRoster) return sizes;
  }
}

/**
 * Generates one squad around a strength level (average OVR of starters).
 * Returns the new players; ids are taken from `nextId`.
 */
/** Nationality mix and league economy for the players of a club. */
export interface SquadContext {
  homeRegionId: string;
  homeShare: number;
  wageFactor: number;
  valueFactor: number;
}

const DEFAULT_CONTEXT: SquadContext = { homeRegionId: 'it', homeShare: 0.55, wageFactor: 1, valueFactor: 1 };

export function generateSquad(
  rng: Rng,
  teamId: number,
  strength: number,
  season: number,
  nextId: () => number,
  ctx: SquadContext = DEFAULT_CONTEXT,
): Player[] {
  const sizes = squadSizes(rng);
  const players: Player[] = [];
  // Prospects replace depth players in random outfield roles.
  const prospectKeys = new Set<number>();
  const outfieldSlots: { role: Role; index: number }[] = [];
  for (const role of ROLES) {
    for (let i = 0; i < sizes[role]; i++) {
      if (role !== 'POR' && i >= GENERATION.startersPerRole[role]) outfieldSlots.push({ role, index: i });
    }
  }
  for (const s of rng.shuffle(outfieldSlots).slice(0, GENERATION.prospectsPerTeam)) {
    prospectKeys.add(ROLES.indexOf(s.role) * 100 + s.index);
  }

  for (const role of ROLES) {
    for (let i = 0; i < sizes[role]; i++) {
      const isStarter = i < GENERATION.startersPerRole[role];
      const isProspect = prospectKeys.has(ROLES.indexOf(role) * 100 + i);
      let age: number;
      let target: number;
      if (isProspect) {
        age = rng.int(GENERATION.prospectAgeMin, GENERATION.prospectAgeMax);
        target = strength - 14 + rng.normal(0, 3) - (GENERATION.prospectAgeMax - age) * 2;
      } else {
        age = randomAge(rng);
        target = strength + rng.normal(0, GENERATION.playerOvrSd);
        if (!isStarter) target -= rng.float(GENERATION.depthPenaltyMin, GENERATION.depthPenaltyMax);
        // Young players are usually not yet at their best.
        target -= Math.max(0, 22 - age) * 1.5;
        // Veterans tend to have declined.
        target -= Math.max(0, age - 31) * 1.2;
      }
      players.push(generatePlayer(rng, { id: nextId(), role, position: squadPosition(role, i), age, targetOvr: target, season, teamId, ...ctx }));
    }
  }
  return players;
}

/** Context of a league: home country mix (more locals in lower divisions) and economy. */
export function leagueContext(l: LeagueDef): SquadContext {
  return { homeRegionId: l.country, homeShare: l.homeShare, wageFactor: wageFactor(l.econ), valueFactor: valueFactor(l.econ) };
}

/**
 * Generates the whole football world: every league of LEAGUES (or only the
 * given ones), its clubs with squads and academies, and free agents.
 */
export function generateWorld(seed: string, leagueIds?: readonly string[]): World {
  const rng = Rng.fromSeed(seed);
  const season = LEAGUE.startSeason;
  let id = 1;
  const nextId = () => id++;
  const players: Record<number, Player> = {};
  const teams: Team[] = [];
  const leagues = LEAGUES.filter((l) => !leagueIds || leagueIds.includes(l.id));

  for (const league of leagues) {
    const rows = CLUB_DATA[league.id] ?? [];
    const ctx = leagueContext(league);
    for (let g = 0; g < league.groups; g++) {
      const groupRows = rows.slice(g * league.teams, (g + 1) * league.teams);
      const n = groupRows.length;
      groupRows.forEach(([name, abbrev, c1, c2, crest, zone], i) => {
        // Strongest first: strength and reputation fall along the list, with noise.
        const t = Math.max(0, Math.min(1, 1 - i / Math.max(1, n - 1) + rng.normal(0, GENERATION.tierStrengthSd)));
        const strength = league.strength[0] + t * (league.strength[1] - league.strength[0]);
        const reputation = Math.round(
          Math.max(10, Math.min(99, league.reputation[0] + t * (league.reputation[1] - league.reputation[0]) + rng.normal(0, GENERATION.tierReputationSd))),
        );
        const teamId = teams.length;
        for (const p of generateSquad(rng, teamId, strength, season, nextId, ctx)) players[p.id] = p;
        const finances = initialFinances(reputation, league.econ);
        for (let k = 0; k < YOUTH.initialSize; k++) {
          const y = makeYouthPlayer(rng, { id: nextId(), teamId, level: strength, youthLevel: finances.youthLevel, season, ctx });
          players[y.id] = y;
        }
        const words = name.split(' ');
        teams.push({
          id: teamId,
          name,
          city: words.length > 1 ? words.slice(0, -1).join(' ') : name,
          abbrev,
          colors: [c1, c2],
          tier: Math.min(4, 1 + Math.floor((4 * i) / n)),
          crest,
          leagueId: league.id,
          group: league.groups > 1 ? GROUP_LABELS[g] : null,
          zone,
          reputation,
          baseReputation: reputation,
          finances,
          tactics: {
            formation: '4-4-2',
            lineup: FORMATIONS['4-4-2'].map(() => null),
            bench: [],
            autoLineup: true,
          },
        });
      });
    }
    // Free agents at the level of the league.
    for (let i = 0; i < GENERATION.freeAgentsPerLeague * league.groups; i++) {
      const role = rng.weighted(ROLES, (r) => GENERATION.rosterTemplate[r]);
      const p = generatePlayer(rng, {
        id: nextId(),
        role,
        age: randomAge(rng),
        targetOvr: league.strength[0] - GENERATION.freeAgentOvrGap + rng.normal(0, 4),
        season,
        teamId: null,
        ...ctx,
      });
      p.contract.expiresSeason = season - 1;
      players[p.id] = p;
    }
  }
  for (const team of teams) {
    const payroll = Object.values(players).reduce((s, p) => s + (p.teamId === team.id ? p.contract.salary : 0), 0);
    team.finances.wageBudget = Math.max(boardWageBudget(team), roundMoney(payroll * 1.05));
  }
  return { teams, players, nextPlayerId: id, season, rng };
}
