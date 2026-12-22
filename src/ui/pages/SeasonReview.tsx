import { Trophy } from 'lucide-react';
import { useState } from 'react';
import { nationName } from '../../engine/intl/intl';
import { useGame } from '../../store/gameStore';
import { Ovr } from '../components/Badges';
import { CoachLink } from '../components/CoachBits';
import { Crest } from '../components/Crest';
import { Flag } from '../components/Flag';
import { PlayerLink, TeamLink } from '../components/Links';
import { Card, PageHead, Stat } from '../components/Page';
import { money, seasonLabel } from '../format';
import { playerOvr } from '../../engine/ratings';

/** End-of-season review: the user's season and every winner. */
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
  const u = review.user;
  const team = game.teams[u.teamId];
  const coach = u.coachId !== null ? game.coaches?.[u.coachId] : undefined;
  const scorer = u.topScorer ? game.players[u.topScorer.playerId] : undefined;
  const best = u.bestPlayer ? game.players[u.bestPlayer.playerId] : undefined;
  const balance = u.revenue - u.expenses;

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

      <div className="hero" style={{ ['--h1' as string]: team.colors[0], ['--h2' as string]: '#0b1220' }} data-testid="review-hero">
        <Crest team={team} size={96} />
        <div>
          <div className="row tiny" style={{ letterSpacing: '0.1em', textTransform: 'uppercase', fontWeight: 700, opacity: 0.85 }}>
            La tua stagione · {u.leagueName}
          </div>
          <h1>{team.name}</h1>
          <div className="hero-sub">
            <b>{u.outcome}</b>
            {coach && (
              <span>
                · Allenatore <CoachLink coach={coach} />
              </span>
            )}
          </div>
          {u.trophies.length > 0 && (
            <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }} data-testid="review-trophies">
              {u.trophies.map((t) => (
                <span key={t} className="chip gold">
                  <Trophy size={14} /> {t}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="hero-stats">
          <div className="stat">
            <span className="label">Posizione</span>
            <span className="value">
              {u.position}°/{u.size}
            </span>
          </div>
          <div className="stat">
            <span className="label">Punti</span>
            <span className="value">{u.points}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <Stat label="Vittorie · pareggi · sconfitte" value={`${u.won} · ${u.drawn} · ${u.lost}`} />
        <Stat label="Gol fatti · subiti" value={`${u.goalsFor} · ${u.goalsAgainst}`} />
        <Stat label="Coppa nazionale" value={<span style={{ fontSize: 18 }}>{u.cup ?? '—'}</span>} />
        <Stat label="Europa" value={<span style={{ fontSize: 18 }}>{u.europe ?? 'Non qualificata'}</span>} />
      </div>
      <div className="grid grid-3">
        <Card title="Protagonisti">
          <dl className="kv">
            <dt>Capocannoniere</dt>
            <dd>{scorer ? <><PlayerLink player={scorer} /> ({u.topScorer!.goals} gol)</> : '—'}</dd>
            <dt>Miglior giocatore</dt>
            <dd>
              {best ? (
                <>
                  <PlayerLink player={best} /> (media voto {u.bestPlayer!.rating.toFixed(2).replace('.', ',')}) <Ovr value={playerOvr(best)} />
                </>
              ) : (
                '—'
              )}
            </dd>
          </dl>
        </Card>
        <Card title="Bilancio">
          <dl className="kv">
            <dt>Ricavi</dt>
            <dd>{money(u.revenue)}</dd>
            <dt>Costi</dt>
            <dd>{money(u.expenses)}</dd>
            <dt>Risultato</dt>
            <dd className={balance >= 0 ? 't-good' : 't-bad'}>{money(balance)}</dd>
            <dt>Cassa a fine stagione</dt>
            <dd>{money(u.cashEnd)}</dd>
          </dl>
        </Card>
        <Card title="Mercato">
          <dl className="kv">
            <dt>Arrivi</dt>
            <dd>{u.arrivals}</dd>
            <dt>Partenze</dt>
            <dd>{u.departures}</dd>
          </dl>
        </Card>
      </div>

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
                  <tr key={l.competitionId} className={l.championId === u.teamId ? 'user-row' : undefined}>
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
                    <tr key={c.compId} className={c.winnerId === u.teamId ? 'user-row' : undefined}>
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
                    <tr key={c.compId} className={c.winnerId === u.teamId ? 'user-row' : undefined}>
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
