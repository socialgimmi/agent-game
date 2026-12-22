import { cupRoundName, cupRounds, isCupComp } from '../../engine/cup/cup';
import { EURO_BY_ID, isEuroComp, STAGE_LABEL } from '../../engine/europe/europe';
import type { Fixture, GameState } from '../../engine/types';
import { clientTeams } from '../leagues';
import { href } from '../router';
import { TeamLink } from './Links';

/** One line of the calendar: home - score - away, linking to the match. */
export function FixtureRow({ game, fixture, showRound }: { game: GameState; fixture: Fixture; showRound?: boolean }) {
  const clubs = clientTeams(game);
  const mine = clubs.has(fixture.homeId) || clubs.has(fixture.awayId);
  const r = fixture.result;
  return (
    <tr className={mine ? 'user-row' : undefined}>
      {showRound && (
        <td className="num muted">
          {isEuroComp(fixture.competitionId) ? (
            <span className="badge" style={{ background: EURO_BY_ID[fixture.competitionId].color, color: '#fff' }} title={`${EURO_BY_ID[fixture.competitionId].name} · ${STAGE_LABEL[fixture.stage ?? 'lp']}`}>
              {EURO_BY_ID[fixture.competitionId].short} {fixture.stage === 'lp' ? `G${fixture.round}` : `${STAGE_LABEL[fixture.stage ?? 'lp']}${fixture.leg ? ` ${fixture.leg === 1 ? 'and.' : 'rit.'}` : ''}`}
            </span>
          ) : isCupComp(fixture.competitionId) ? (
            <span className="badge cup-badge" title={cupLabel(game, fixture)}>
              {cupLabel(game, fixture)}
            </span>
          ) : (
            `G${fixture.round}`
          )}
        </td>
      )}
      <td style={{ textAlign: 'right', width: '44%' }}>
        <span style={{ display: 'inline-flex', flexDirection: 'row-reverse' }}>
          <TeamLink team={game.teams[fixture.homeId]} />
        </span>
      </td>
      <td className="center" style={{ width: 90 }}>
        {r ? (
          <a href={href(`/partita/${fixture.id}`)} style={{ fontFamily: 'var(--display)', fontSize: 18, fontWeight: 700, color: 'var(--fg)' }}>
            {r.homeGoals} - {r.awayGoals}
          </a>
        ) : (
          <span className="muted">vs</span>
        )}
        {r && fixture.shootout && (
          <div className="small muted">
            rig. {fixture.shootout[0]}-{fixture.shootout[1]}
          </div>
        )}
      </td>
      <td style={{ width: '44%' }}>
        <TeamLink team={game.teams[fixture.awayId]} />
      </td>
    </tr>
  );
}

/** Short label of a cup match: cup name, round and leg. */
export function cupLabel(game: GameState, f: Fixture): string {
  const comp = game.competitions.find((c) => c.id === f.competitionId && c.season === f.season);
  if (!comp) return 'Coppa';
  const round = cupRoundName(cupRounds(comp), f.cupRound ?? 0);
  return `${comp.name} · ${round}${f.leg ? ` ${f.leg === 1 ? 'and.' : 'rit.'}` : ''}`;
}
