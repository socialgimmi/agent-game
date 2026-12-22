import { cupName, isCupComp } from '../engine/cup/cup';
import { EURO_BY_ID, isEuroComp } from '../engine/europe/europe';
import { activeLeagues, teamCompetition } from '../engine/league/game';
import { competitionIdOf, GROUP_LABELS, LEAGUE_BY_ID, leagueOfCompetition, type LeagueDef } from '../engine/leagues/leagues';
import { REGION_BY_ID } from '../engine/generator/regions';
import type { GameState, Team } from '../engine/types';
import { Flag } from './components/Flag';

export interface CompetitionOption {
  id: string;
  label: string;
  league: LeagueDef;
}

/** Every competition (league or group) of the game, top divisions first within each country. */
export function competitionOptions(game: GameState): CompetitionOption[] {
  const out: CompetitionOption[] = [];
  for (const l of activeLeagues(game)) {
    const groups = l.groups > 1 ? GROUP_LABELS.slice(0, l.groups) : [null];
    for (const g of groups) out.push({ id: competitionIdOf(l.id, g), label: g ? `${l.name} · Girone ${g}` : l.name, league: l });
  }
  return out;
}

export function competitionName(compId: string): string {
  if (isEuroComp(compId)) return EURO_BY_ID[compId].name;
  if (isCupComp(compId)) return cupName(compId.slice(4));
  const l = LEAGUE_BY_ID[leagueOfCompetition(compId)];
  const group = compId.split('-')[1];
  return l ? (group ? `${l.name} · Girone ${group}` : l.name) : compId;
}

export function userCompetitionId(game: GameState): string {
  return teamCompetition(game.teams[game.meta.userTeamId]);
}

export function leagueOf(team: Team): LeagueDef | undefined {
  return LEAGUE_BY_ID[team.leagueId];
}

/** Select with one optgroup per country. */
export function LeaguePicker({ game, value, onChange, testId }: { game: GameState; value: string; onChange: (id: string) => void; testId?: string }) {
  const options = competitionOptions(game);
  const countries = [...new Set(options.map((o) => o.league.country))];
  return (
    <span className="row" style={{ gap: 6 }}>
      <Flag regionId={LEAGUE_BY_ID[leagueOfCompetition(value)]?.country ?? 'it'} size={22} />
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Campionato" data-testid={testId}>
        {countries.map((c) => (
          <optgroup key={c} label={REGION_BY_ID[c]?.name ?? c}>
            {options
              .filter((o) => o.league.country === c)
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </span>
  );
}

/** Small "flag + league" badge for a team. */
export function LeagueBadge({ team }: { team: Team }) {
  const l = leagueOf(team);
  if (!l) return null;
  return (
    <span className="badge" title={l.name}>
      <Flag regionId={l.country} size={14} /> {l.short}
    </span>
  );
}
