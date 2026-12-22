import { Trophy } from 'lucide-react';
import { useState } from 'react';
import { useGame } from '../../store/gameStore';
import { Crest } from '../components/Crest';
import { PlayerCell, TeamLink } from '../components/Links';
import { Card, PageHead } from '../components/Page';
import { StandingsTable } from '../components/StandingsTable';
import { seasonLabel } from '../format';
import { Bracket } from '../components/Bracket';
import { LeaguePicker, userCompetitionId } from '../leagues';

export function HistoryPage() {
  const game = useGame();
  const [open, setOpen] = useState<number | null>(null);
  const [comp, setComp] = useState(() => {
    // The competition the user played in most recently (it changes after a promotion).
    const last = [...game.history].reverse().find((h) => h.table.some((r) => r.teamId === game.meta.userTeamId));
    return last?.competitionId ?? userCompetitionId(game);
  });
  const history = game.history.filter((h) => h.competitionId === comp);
  const seasons = [...history].reverse();
  const selected = history.find((h) => h.season === open);
  const titles = new Map<number, number>();
  for (const h of history) titles.set(h.awards.championId, (titles.get(h.awards.championId) ?? 0) + 1);
  const ranking = [...titles.entries()].sort((a, b) => b[1] - a[1]);

  return (
    <>
      <PageHead eyebrow="Club" title="Albo d'oro">
        <LeaguePicker
          game={game}
          value={comp}
          onChange={(c) => {
            setComp(c);
            setOpen(null);
          }}
          testId="history-league"
        />
      </PageHead>
      {seasons.length === 0 ? (
        <div className="card empty">Nessuna stagione conclusa in questo campionato. L'albo d'oro si aggiorna alla fine di ogni stagione.</div>
      ) : (
        <div className="stack">
          {ranking.length > 0 && (
            <div className="grid grid-4">
              {ranking.slice(0, 4).map(([teamId, n]) => (
                <Card key={teamId}>
                  <div className="row" style={{ gap: 12 }}>
                    <Crest team={game.teams[teamId]} size={44} stars={n} />
                    <div className="stack" style={{ gap: 2 }}>
                      <b>{game.teams[teamId].name}</b>
                      <span className="muted small">
                        <Trophy size={13} style={{ verticalAlign: -2 }} /> {n} {n === 1 ? 'titolo' : 'titoli'}
                      </span>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
          <div className="card flush">
            <div className="table-wrap">
              <table data-testid="history">
                <thead>
                  <tr>
                    <th>Stagione</th>
                    <th>Campione</th>
                    <th>Capocannoniere</th>
                    <th>Miglior giocatore</th>
                    <th>Promosse / retrocesse</th>
                    <th className="num">La tua squadra</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {seasons.map((h) => {
                    const pos = h.table.findIndex((r) => r.teamId === h.userTeamId);
                    const ts = h.awards.topScorer;
                    const bp = h.awards.bestPlayer;
                    return (
                      <tr key={h.season} className={open === h.season ? 'selected' : undefined}>
                        <td>
                          <b>{seasonLabel(h.season)}</b>
                        </td>
                        <td>
                          <TeamLink team={game.teams[h.awards.championId]} /> <span className="muted small">{h.table[0].points} pt</span>
                        </td>
                        <td>{ts ? <PlayerCell game={game} player={game.players[ts.playerId]} size={28} sub={<span>{ts.goals} gol</span>} /> : '–'}</td>
                        <td>{bp ? <PlayerCell game={game} player={game.players[bp.playerId]} size={28} /> : '–'}</td>
                        <td className="small">
                          {h.promoted.length > 0 && <div className="t-top">▲ {h.promoted.map((id) => game.teams[id]?.abbrev).join(', ')}</div>}
                          {h.relegated.length > 0 && <div className="t-bad">▼ {h.relegated.map((id) => game.teams[id]?.abbrev).join(', ')}</div>}
                          {!h.promoted.length && !h.relegated.length && <span className="muted">–</span>}
                        </td>
                        <td className="num">{pos >= 0 ? `${pos + 1}° · ${h.table[pos].points} pt` : '–'}</td>
                        <td className="actions">
                          <button className="btn-sm" onClick={() => setOpen(open === h.season ? null : h.season)}>
                            {open === h.season ? 'Chiudi' : 'Classifica'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          {selected && (
            <Card title={`Classifica finale ${seasonLabel(selected.season)}`} flush>
              <StandingsTable game={game} table={selected.table} competitionId={selected.competitionId} />
            </Card>
          )}
          {selected && selected.playoffs.length > 0 && (
            <Card title="Playoff e spareggi">
              <div className="stack">
                {selected.playoffs.map((r) => (
                  <Bracket key={r.name} game={game} record={r} />
                ))}
              </div>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
