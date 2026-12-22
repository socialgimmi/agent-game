import { useMemo, useState } from 'react';
import {
  callUp,
  confederationOf,
  INTL_COMPS,
  intlRanking,
  isAfricaCupSeason,
  isEuroSeason,
  isWorldCupSeason,
  nationName,
  nationStrength,
  qualifierTables,
} from '../../engine/intl/intl';
import { squadOf } from '../../engine/league/game';
import { playerOvr } from '../../engine/ratings';
import type { IntlMatch } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { Ovr, PosBadge } from '../components/Badges';
import { Flag } from '../components/Flag';
import { PlayerCell, PlayerLink, TeamLink } from '../components/Links';
import { Card, PageHead, Tabs } from '../components/Page';
import { seasonLabel } from '../format';

type View = 'ranking' | 'qualifiers' | 'tournaments' | 'nation';

function Nation({ id, size = 18 }: { id: string; size?: number }) {
  return (
    <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      <Flag regionId={id} size={size} /> {nationName(id)}
    </span>
  );
}

function MatchLine({ m }: { m: IntlMatch }) {
  return (
    <tr>
      <td className="small muted">{INTL_COMPS[m.compId]?.short ?? m.compId}{m.stage && m.compId !== 'friendly' ? ` · ${m.stage}` : ''}</td>
      <td style={{ textAlign: 'right' }}>
        <span style={{ display: 'inline-flex', flexDirection: 'row-reverse' }}>
          <Nation id={m.homeId} />
        </span>
      </td>
      <td className="center">
        <b>
          {m.homeGoals} - {m.awayGoals}
        </b>
        {m.pens && <div className="small muted">rig. {m.pens[0]}-{m.pens[1]}</div>}
      </td>
      <td>
        <Nation id={m.awayId} />
      </td>
    </tr>
  );
}

export function NationsPage() {
  const game = useGame();
  const season = game.meta.season;
  const [view, setView] = useState<View>('ranking');
  const ranking = useMemo(() => intlRanking(game), [game]);
  const strength = useMemo(() => new Map(ranking.map((n) => [n.id, nationStrength(callUp(game, n.id))])), [game, ranking]);
  const [nation, setNation] = useState(() => game.players[squadOf(game, game.meta.userTeamId)[0]?.id]?.regionId ?? 'it');
  const userIntl = squadOf(game, game.meta.userTeamId)
    .filter((p) => (p.caps ?? 0) > 0 || ranking.some((n) => n.squad.includes(p.id)))
    .sort((a, b) => (b.caps ?? 0) - (a.caps ?? 0));
  const quals = qualifierTables(game);
  const next = isWorldCupSeason(season)
    ? `Mondiale ${season + 1} (qualificazioni in corso)`
    : isEuroSeason(season)
      ? `Europeo e Copa América ${season + 1} (qualificazioni europee in corso)`
      : 'Stagione di amichevoli';
  const nationState = game.intl.nations[nation];
  const squad = (nationState?.squad.length ? nationState.squad.map((id) => game.players[id]).filter(Boolean) : callUp(game, nation)).sort(
    (a, b) => ['POR', 'DIF', 'CEN', 'ATT'].indexOf(a.role) - ['POR', 'DIF', 'CEN', 'ATT'].indexOf(b.role) || playerOvr(b) - playerOvr(a),
  );
  const nationMatches = game.intl.matches.filter((m) => m.homeId === nation || m.awayId === nation).slice(-12).reverse();

  return (
    <>
      <PageHead eyebrow={`Nazionali · ${seasonLabel(season)}`} title="Calcio internazionale">
        <span className="chip" style={{ whiteSpace: 'normal', maxWidth: '100%' }}>{next}{isAfricaCupSeason(season) ? " · Coppa d'Africa a gennaio" : ''}</span>
      </PageHead>
      <p className="muted small" style={{ marginBottom: 12 }}>
        Le nazionali sono gestite dal computer. Nelle soste i migliori giocatori vengono convocati: tornano più stanchi e possono infortunarsi. La Coppa d'Africa ferma i giocatori africani per alcune giornate; chi gioca un torneo estivo inizia la stagione meno brillante.
      </p>
      <Tabs
        value={view}
        onChange={setView}
        options={[
          { id: 'ranking', label: 'Ranking' },
          { id: 'qualifiers', label: 'Qualificazioni' },
          { id: 'tournaments', label: 'Albo d’oro' },
          { id: 'nation', label: 'Squadra nazionale' },
        ]}
      />
      {view === 'ranking' && (
        <div className="grid grid-2">
          <Card title="Ranking mondiale" flush>
            <div className="table-wrap">
              <table data-testid="intl-ranking">
                <thead>
                  <tr>
                    <th className="num">#</th>
                    <th>Nazionale</th>
                    <th>Conf.</th>
                    <th className="num">Punti</th>
                    <th className="num" title="Media dei migliori 11">Forza</th>
                    <th className="num">Titoli</th>
                  </tr>
                </thead>
                <tbody>
                  {ranking.map((n, i) => (
                    <tr key={n.id}>
                      <td className="num">{i + 1}</td>
                      <td>
                        <a href="#" onClick={(e) => { e.preventDefault(); setNation(n.id); setView('nation'); }}>
                          <Nation id={n.id} />
                        </a>
                      </td>
                      <td className="small muted">{confederationOf(n.id)}</td>
                      <td className="num">{n.elo}</td>
                      <td className="num">{Math.round(strength.get(n.id) ?? 0)}</td>
                      <td className="num">{n.titles.length || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <div className="stack">
            <Card title="I tuoi nazionali" flush>
              {userIntl.length === 0 ? (
                <p className="muted small" style={{ padding: 16 }}>Nessun giocatore della tua rosa è nel giro della nazionale.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <tbody>
                      {userIntl.map((p) => (
                        <tr key={p.id}>
                          <td>
                            <PlayerCell game={game} player={p} size={26} />
                          </td>
                          <td>
                            <Flag regionId={p.regionId} size={16} />
                          </td>
                          <td className="num small">{p.caps ?? 0} pres.</td>
                          <td className="num small">{p.intlGoals ?? 0} gol</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            <Card title="Ultime partite" flush>
              <div className="table-wrap">
                <table className="compact">
                  <tbody>
                    {game.intl.matches.slice(-15).reverse().map((m) => (
                      <MatchLine key={m.id} m={m} />
                    ))}
                  </tbody>
                </table>
              </div>
              {game.intl.matches.length === 0 && <p className="muted small" style={{ padding: 16 }}>Le nazionali giocano nelle soste del campionato.</p>}
            </Card>
          </div>
        </div>
      )}
      {view === 'qualifiers' &&
        (quals.length === 0 ? (
          <div className="card empty">Nessuna qualificazione in questa stagione: le nazionali giocano amichevoli.</div>
        ) : (
          <div className="grid grid-3">
            {quals.map((q) => (
              <Card key={q.group} title={`${INTL_COMPS[q.compId].name} · ${q.group === 'SA' ? 'Sudamerica' : q.group === 'AF' ? 'Africa' : `Gruppo ${q.group}`}`} flush>
                <div className="table-wrap">
                  <table className="compact">
                    <thead>
                      <tr>
                        <th>Squadra</th>
                        <th className="num">G</th>
                        <th className="num">DR</th>
                        <th className="num">Pt</th>
                      </tr>
                    </thead>
                    <tbody>
                      {q.rows.map((r) => (
                        <tr key={r.nationId}>
                          <td>
                            <Nation id={r.nationId} size={16} />
                          </td>
                          <td className="num">{r.played}</td>
                          <td className="num">{r.goalsFor - r.goalsAgainst}</td>
                          <td className="num">
                            <b>{r.points}</b>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ))}
          </div>
        ))}
      {view === 'tournaments' && (
        <Card title="Tornei per nazionali" flush>
          {game.intl.tournaments.length === 0 ? (
            <p className="muted small" style={{ padding: 16 }}>
              Il primo torneo si giocherà nell'estate del {isEuroSeason(season) || isWorldCupSeason(season) ? season + 1 : season + 2}.
            </p>
          ) : (
            <div className="table-wrap">
              <table data-testid="intl-tournaments">
                <thead>
                  <tr>
                    <th>Anno</th>
                    <th>Torneo</th>
                    <th>Vincitrice</th>
                    <th>Finalista</th>
                    <th>Ospitante</th>
                    <th>Capocannoniere</th>
                  </tr>
                </thead>
                <tbody>
                  {[...game.intl.tournaments].reverse().map((t) => (
                    <tr key={`${t.id}-${t.season}`}>
                      <td>{t.season + 1}</td>
                      <td>{t.name}</td>
                      <td>
                        <Nation id={t.winnerId} />
                      </td>
                      <td>
                        <Nation id={t.runnerUpId} />
                      </td>
                      <td>
                        <Nation id={t.hostId} />
                      </td>
                      <td>
                        {t.topScorer && game.players[t.topScorer.playerId] ? (
                          <>
                            <PlayerLink player={game.players[t.topScorer.playerId]} /> ({t.topScorer.goals})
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
          )}
        </Card>
      )}
      {view === 'nation' && (
        <>
          <div className="toolbar">
            <select value={nation} onChange={(e) => setNation(e.target.value)} aria-label="Nazionale" data-testid="nation-picker">
              {ranking.map((n) => (
                <option key={n.id} value={n.id}>
                  {nationName(n.id)}
                </option>
              ))}
            </select>
            <span className="chip">
              <Flag regionId={nation} size={16} /> Punti ranking {nationState?.elo} · forza {Math.round(strength.get(nation) ?? 0)}
              {nationState?.titles.length ? ` · ${nationState.titles.length} titoli` : ''}
            </span>
          </div>
          <div className="grid grid-2">
            <Card title={nationState?.squad.length ? 'Ultimi convocati' : 'Possibili convocati'} flush>
              <div className="table-wrap">
                <table>
                  <tbody>
                    {squad.map((p) => (
                      <tr key={p.id} className={p.teamId === game.meta.userTeamId ? 'user-row' : undefined}>
                        <td>
                          <PosBadge pos={p.position} />
                        </td>
                        <td>
                          <PlayerLink player={p} />
                        </td>
                        <td>{p.teamId !== null && <TeamLink team={game.teams[p.teamId]} size={16} />}</td>
                        <td className="num">
                          <Ovr value={playerOvr(p)} />
                        </td>
                        <td className="num small">{p.caps ?? 0} pres.</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card title="Partite recenti" flush>
              <div className="table-wrap">
                <table className="compact">
                  <tbody>
                    {nationMatches.map((m) => (
                      <MatchLine key={m.id} m={m} />
                    ))}
                  </tbody>
                </table>
              </div>
              {nationMatches.length === 0 && <p className="muted small" style={{ padding: 16 }}>Nessuna partita giocata di recente.</p>}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
