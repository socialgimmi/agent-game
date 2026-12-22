import { useState } from 'react';
import { leagueOfCompetition } from '../../engine/leagues/leagues';
import { computeStandings } from '../../engine/league/standings';
import { useGame } from '../../store/gameStore';
import { Bracket } from '../components/Bracket';
import { Card, PageHead } from '../components/Page';
import { StandingsTable } from '../components/StandingsTable';
import { seasonLabel } from '../format';
import { competitionName, LeaguePicker, userCompetitionId } from '../leagues';

export function Standings() {
  const game = useGame();
  const [comp, setComp] = useState(() => userCompetitionId(game));
  const current = computeStandings(game.teams, game.fixtures, comp, game.meta.season);
  // In the off-season the new calendar does not exist yet: show the last final table.
  const last = [...game.history].reverse().find((h) => h.competitionId === comp);
  const useLast = current.length === 0 && last !== undefined;
  const table = useLast ? last.table : current;
  const season = useLast ? last.season : game.meta.season;
  const leagueId = leagueOfCompetition(comp);
  const lastSummaries = game.history.filter((h) => h.season === game.history.at(-1)?.season && h.leagueId === leagueId);
  const playoffs = lastSummaries.flatMap((h) => h.playoffs).filter((r, i, a) => a.findIndex((x) => x.name === r.name) === i);

  return (
    <>
      <PageHead eyebrow={competitionName(comp)} title={`Classifica ${seasonLabel(season)}${useLast ? ' (finale)' : ''}`}>
        <LeaguePicker game={game} value={comp} onChange={setComp} testId="league-picker" />
      </PageHead>
      {table.length === 0 ? (
        <div className="card empty">Classifica non ancora disponibile.</div>
      ) : (
        <div className="card flush">
          <StandingsTable game={game} table={table} competitionId={comp} />
        </div>
      )}
      <div className="zone-legend">
        <span>
          <i style={{ background: 'var(--accent)' }} /> Promozione / titolo
        </span>
        <span>
          <i style={{ background: 'var(--info)' }} /> Playoff o spareggio
        </span>
        <span>
          <i style={{ background: 'var(--warn)' }} /> Playout o spareggio salvezza
        </span>
        <span>
          <i style={{ background: 'var(--danger)' }} /> Retrocessione
        </span>
        <span>A parità di punti: differenza reti, gol fatti, vittorie.</span>
      </div>
      {playoffs.length > 0 && (
        <div className="stack" style={{ marginTop: 16 }}>
          {playoffs.map((rec) => (
            <Card key={rec.name} title={`${rec.name} ${seasonLabel(lastSummaries[0].season)}`} action={<span className="badge green">Vince {game.teams[rec.winnerId].name} · {rec.outcome}</span>}>
              <Bracket game={game} record={rec} />
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
