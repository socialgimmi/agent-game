import { useState } from 'react';
import { nationName } from '../../engine/intl/intl';
import { useGame } from '../../store/gameStore';
import { Flag } from '../components/Flag';
import { PlayerLink, TeamLink } from '../components/Links';
import { Card, PageHead, Stat } from '../components/Page';
import { money, seasonLabel, signedMoney } from '../format';
import { clientTeams } from '../leagues';

/** End-of-season review: the agency's season and every winner. */
export function SeasonReviewPage() {
  const game = useGame();
  const reviews = [...(game.reviews ?? [])].sort((a, b) => b.season - a.season);
  const [season, setSeason] = useState<number | null>(null);
  const review = reviews.find((r) => r.season === season) ?? reviews[0];
  if (!review) {
    return (
      <>
        <PageHead eyebrow="Stagione" title="Riepilogo stagione" />
        <div className="card empty">Il riepilogo sarà disponibile al termine della prima stagione.</div>
      </>
    );
  }
  const a = review.agent;
  const best = a.bestClient ? game.players[a.bestClient.playerId] : undefined;
  const clubs = clientTeams(game);

  return (
    <>
      <PageHead eyebrow="Fine stagione" title={`Riepilogo ${seasonLabel(review.season)}`}>
        {reviews.length > 1 && (
          <select value={review.season} onChange={(e) => setSeason(Number(e.target.value))} aria-label="Stagione">
            {reviews.map((r) => (
              <option key={r.season} value={r.season}>
                {seasonLabel(r.season)}
              </option>
            ))}
          </select>
        )}
      </PageHead>

      <div className="grid grid-4" style={{ marginBottom: 16 }} data-testid="review-agency">
        <Stat label="Assistiti a fine stagione" value={a.clients} />
        <Stat label="Contratti firmati" value={a.deals} />
        <Stat label="Entrate · uscite" value={`${money(a.income)} · ${money(a.expenses)}`} delta={`risultato ${signedMoney(a.income - a.expenses)}`} />
        <Stat label="Cassa · reputazione" value={`${money(a.cash)} · ${a.reputation}`} />
      </div>
      {best && (
        <div className="notice ok">
          <span>
            Il tuo assistito migliore: <PlayerLink player={best} />, media voto {a.bestClient!.rating.toFixed(2).replace('.', ',')}.
          </span>
        </div>
      )}

      <div className="grid grid-2">
        <Card title="Campionati" flush>
          <div className="table-wrap">
            <table data-testid="review-leagues">
              <thead>
                <tr>
                  <th>Campionato</th>
                  <th>Campione</th>
                  <th>Seconda</th>
                  <th>Capocannoniere</th>
                </tr>
              </thead>
              <tbody>
                {review.leagues.map((l) => (
                  <tr key={l.competitionId} className={clubs.has(l.championId) ? 'user-row' : undefined}>
                    <td className="small">{l.name}</td>
                    <td>
                      <TeamLink team={game.teams[l.championId]} size={18} />
                    </td>
                    <td>{l.runnerUpId !== null ? <TeamLink team={game.teams[l.runnerUpId]} size={16} short /> : '—'}</td>
                    <td className="small">
                      {l.topScorer && game.players[l.topScorer.playerId] ? (
                        <>
                          <PlayerLink player={game.players[l.topScorer.playerId]} short /> ({l.topScorer.goals})
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <div className="stack">
          <Card title="Coppe nazionali" flush>
            <div className="table-wrap">
              <table data-testid="review-cups">
                <tbody>
                  {review.cups.length === 0 && (
                    <tr>
                      <td className="muted">Nessuna coppa nazionale disputata in questa stagione.</td>
                    </tr>
                  )}
                  {review.cups.map((c) => (
                    <tr key={c.compId} className={clubs.has(c.winnerId) ? 'user-row' : undefined}>
                      <td className="small">{c.name}</td>
                      <td>
                        <TeamLink team={game.teams[c.winnerId]} size={18} />
                      </td>
                      <td className="small muted">
                        finale con <TeamLink team={game.teams[c.runnerUpId]} size={14} short />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Coppe europee" flush>
            <div className="table-wrap">
              <table data-testid="review-europe">
                <tbody>
                  {review.europe.length === 0 && (
                    <tr>
                      <td className="muted">Nessuna coppa europea disputata.</td>
                    </tr>
                  )}
                  {review.europe.map((c) => (
                    <tr key={c.compId} className={clubs.has(c.winnerId) ? 'user-row' : undefined}>
                      <td className="small">{c.name}</td>
                      <td>
                        <TeamLink team={game.teams[c.winnerId]} size={18} />
                      </td>
                      <td className="small muted">
                        finale con <TeamLink team={game.teams[c.runnerUpId]} size={14} short />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Nazionali" flush>
            <div className="table-wrap">
              <table data-testid="review-intl">
                <tbody>
                  {review.intl.length === 0 && (
                    <tr>
                      <td className="muted">Nessun torneo per nazionali in questa stagione.</td>
                    </tr>
                  )}
                  {review.intl.map((t) => (
                    <tr key={t.id}>
                      <td className="small">{t.name}</td>
                      <td>
                        <span className="row">
                          <Flag regionId={t.winnerId} size={18} /> <b>{nationName(t.winnerId)}</b>
                        </span>
                      </td>
                      <td className="small muted">
                        finale con {nationName(t.runnerUpId)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
