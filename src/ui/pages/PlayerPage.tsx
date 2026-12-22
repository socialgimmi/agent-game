import { Eye, Star } from 'lucide-react';
import { EURO_BY_ID, isEuroComp } from '../../engine/europe/europe';
import { LEAGUE_BY_ID, leagueOfCompetition } from '../../engine/leagues/leagues';
import { sumStats } from '../../engine/league/stats';
import { ageOf, playerOvr } from '../../engine/ratings';
import { isClient, mandateOf } from '../../engine/agent/agent';
import { estimateAttribute } from '../../engine/agent/estimate';
import { rivalById } from '../../engine/agent/rivals';
import { knowledgeOf, visitObstacle, visitPlayer } from '../../engine/agent/scouting';
import { toggleShortlist, tripCost } from '../../engine/agent/recruit';
import { ATTRIBUTE_GROUPS, OTHER_AGENT, POSITIONS, type PlayerSeasonStats } from '../../engine/types';
import { positionRating } from '../../engine/ai/lineup';
import { POSITION_LABEL, POSITION_NAME, positionFit } from '../../engine/positions';
import { useGame, useGameStore } from '../../store/gameStore';
import { FitnessBar, LevelCell, Ovr, PosBadge, PotentialCell, StatusBadges } from '../components/Badges';
import { ApproachButton, ClientActions, MandateCard } from '../components/AgentActions';
import { act } from '../components/act';
import { ImageCard } from '../components/Image';
import { EventCard, PersonalityCard } from '../components/People';
import { LineChart } from '../components/Charts';
import { Face } from '../components/Face';
import { Flag } from '../components/Flag';
import { TeamLink } from '../components/Links';
import { Card } from '../components/Page';
import { ATTRIBUTE_LABEL, euro, money, ratingClass, regionName, seasonLabel } from '../format';
import { href } from '../router';

export function PlayerPage({ playerId }: { playerId: number }) {
  const game = useGame();
  const { mutate } = useGameStore.getState();
  const p = game.players[playerId];
  if (!p) return <p>Giocatore non trovato.</p>;
  const positionRows = POSITIONS.filter((pos) => (p.position === 'GK') === (pos === 'GK'))
    .map((pos) => ({ pos, fit: positionFit(p, pos), rating: Math.round(positionRating(p, pos)) }))
    .sort((a, b) => b.rating - a.rating);
  const season = game.meta.season;
  const ovr = playerOvr(p);
  const team = p.teamId !== null ? game.teams[p.teamId] : null;
  const mine = isClient(p);
  const rival = rivalById(game, p.agentId);
  const seen = knowledgeOf(game, p.id);
  const visit = visitObstacle(game, p);
  // Goalkeepers: their own skills first; outfield players: no goalkeeping.
  const attrGroups = p.role === 'POR' ? [...ATTRIBUTE_GROUPS.filter((g) => g.id === 'Portiere'), ...ATTRIBUTE_GROUPS.filter((g) => g.id !== 'Portiere')] : ATTRIBUTE_GROUPS.filter((g) => g.id !== 'Portiere');
  const shortlisted = game.shortlist.includes(p.id);

  const groups = new Map<string, PlayerSeasonStats[]>();
  for (const s of p.stats) {
    const key = `${s.season}:${s.teamId}:${s.competitionId}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const seasons = [...groups.values()]
    .map((lines) => ({ season: lines[0].season, teamId: lines[0].teamId, comp: lines[0].competitionId, t: sumStats(lines) }))
    .sort((a, b) => b.season - a.season || Number(isEuroComp(a.comp)) - Number(isEuroComp(b.comp)));
  const dayOf = new Map(game.fixtures.map((f) => [f.id, f.day]));
  const moves = [...(p.moves ?? [])].reverse();
  const moveKind = (m: NonNullable<typeof p.moves>[number]) =>
    m.loan === 'start' ? 'Prestito' : m.loan === 'end' ? 'Rientro dal prestito' : m.toTeamId === null ? 'Svincolato' : m.fromTeamId === null ? 'Da svincolato' : 'Trasferimento';
  const nationSquad = game.intl.nations[p.regionId]?.squad.includes(p.id) ?? false;
  const recent = sumStats(p.stats);
  const o = p.older;
  const apps = recent.appearances + (o?.appearances ?? 0);
  const career = {
    appearances: apps,
    goals: recent.goals + (o?.goals ?? 0),
    assists: recent.assists + (o?.assists ?? 0),
    cleanSheets: recent.cleanSheets + (o?.cleanSheets ?? 0),
    avgRating: apps ? (p.stats.reduce((n, x) => n + x.ratingSum, 0) + (o?.ratingSum ?? 0)) / apps : 0,
  };
  const mandate = mandateOf(game, p.id);
  const evolution = [...p.history.map((h) => ({ label: String(h.season).slice(2), value: h.ovr })), { label: 'Ora', value: ovr }];
  const matches = Object.values(game.results)
    .filter((m) => m.players.some((l) => l.playerId === p.id))
    .sort((a, b) => (dayOf.get(b.fixtureId) ?? b.round) - (dayOf.get(a.fixtureId) ?? a.round))
    .slice(0, 8);

  return (
    <>
      <div className="hero" style={{ ['--h1' as string]: team ? team.colors[0] : '#334155', ['--h2' as string]: '#0b1220' }}>
        <Face player={p} season={season} colors={team?.colors} size={120} />
        <div>
          <div className="row tiny" style={{ letterSpacing: '0.1em', textTransform: 'uppercase', fontWeight: 700, opacity: 0.85 }}>
            <PosBadge pos={p.position} /> {POSITION_NAME[p.position]}
            {p.altPositions && p.altPositions.length > 0 && ` · anche ${p.altPositions.map((a) => POSITION_LABEL[a]).join(', ')}`}{' '}
            {p.squad === 'youth' && '· Vivaio'}
          </div>
          <h1>
            {p.firstName} {p.lastName}
          </h1>
          <div className="hero-sub">
            <Flag regionId={p.regionId} size={20} /> {regionName(p.regionId)} · {ageOf(p, season)} anni ·{' '}
            {team ? <a href={href(`/squadra/${team.id}`)} style={{ color: '#fff', fontWeight: 700 }}>{team.name}</a> : 'Svincolato'}
            {p.loan && ` (in prestito da ${game.teams[p.loan.fromTeamId].name})`}
            {p.retired && ` · Ritirato nel ${p.retiredSeason}`}
          </div>
        </div>
        <div className="hero-stats">
          <div className="stat">
            <span className="label">{mine ? 'Livello' : 'Livello stimato'}</span>
            <LevelCell game={game} p={p} size="lg" />
          </div>
          <div className="stat">
            <span className="label">Potenziale</span>
            <span className="value" style={{ fontSize: 22 }}>
              <PotentialCell game={game} p={p} />
            </span>
          </div>
          <div className="stat">
            <span className="label">Valore</span>
            <span className="value">{money(p.value)}</span>
          </div>
        </div>
      </div>

      {!p.retired && (
        <div className="toolbar">
          {mine ? <ClientActions player={p} /> : <ApproachButton player={p} />}
          {!mine && (
            <button disabled={!!visit} title={visit ?? 'Un giorno a seguirlo: le stime su di lui diventano più precise'} onClick={() => void act((g) => visitPlayer(g, p.id))} data-testid="visit">
              <Eye size={15} /> Vai a vederlo ({euro(tripCost(game, p))})
            </button>
          )}
          {!mine && (
            <button onClick={() => void mutate((g) => toggleShortlist(g, p.id))}>
              <Star size={15} fill={shortlisted ? 'var(--gold)' : 'none'} color={shortlisted ? 'var(--gold)' : 'currentColor'} /> {shortlisted ? 'Tra i preferiti' : 'Aggiungi ai preferiti'}
            </button>
          )}
          <span className="row" style={{ marginLeft: 'auto' }}>
            <StatusBadges p={p} season={season} />
          </span>
        </div>
      )}
      {game.agent.events
        .filter((e) => e.playerId === p.id)
        .map((e) => (
          <div key={e.id} style={{ marginBottom: 16 }}>
            <EventCard event={e} />
          </div>
        ))}
      {!mine && !p.retired && (
        <p className="muted small">I numeri di chi non è un tuo assistito sono stime: diventano più precise con lo scouting e guardandolo dal vivo.{seen >= 0.5 && ` Lo hai osservato ${Math.max(1, Math.round(seen))} ${Math.round(seen) <= 1 ? 'volta' : 'volte'}.`}</p>
      )}

      <div className="grid grid-3">
        <Card title="Attributi" data-testid="attributes">
          <table className="compact">
            {attrGroups.map((g) => (
              <tbody key={g.id}>
                <tr>
                  <td colSpan={3} className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700, paddingTop: 10 }}>
                    {g.id}
                  </td>
                </tr>
                {g.keys.map((k) => {
                  const r = estimateAttribute(game, p, k);
                  const mid = (r.low + r.high) / 2;
                  return (
                  <tr key={k}>
                    <td className="muted">{ATTRIBUTE_LABEL[k]}</td>
                    <td className="num nowrap" style={{ width: 60 }}>
                      <b>{r.low === r.high ? r.low : `${r.low}–${r.high}`}</b>
                    </td>
                    <td style={{ width: '55%' }}>
                      <span className="bar">
                        <span className={ratingClass(mid)} style={{ width: `${mid}%` }} />
                      </span>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </Card>
        <div className="stack">
        <Card title="Contratto e condizione">
          <dl className="kv">
            <dt>Squadra</dt>
            <dd>{team ? <TeamLink team={team} plain /> : 'Svincolato'}</dd>
            <dt>Stipendio</dt>
            <dd>{p.teamId === null ? '–' : `${money(p.contract.salary)} / anno`}</dd>
            <dt>Scadenza</dt>
            <dd>{p.teamId === null ? '–' : seasonLabel(p.contract.expiresSeason)}</dd>
            {mine && !!p.contract.clause && (
              <>
                <dt>Clausola rescissoria</dt>
                <dd>{money(p.contract.clause)}</dd>
              </>
            )}
            <dt>Procuratore</dt>
            <dd>{mine ? 'Tu' : rival ? <a href={href('/rivali')}>{rival.name}</a> : p.agentId === OTHER_AGENT ? 'Un altro procuratore' : 'Nessuno'}</dd>
            <dt>Condizione</dt>
            <dd>
              <FitnessBar value={p.fitness} /> {Math.round(p.fitness)}%
            </dd>
            {p.injury && (
              <>
                <dt>Infortunio</dt>
                <dd>
                  {p.injury.type} ({p.injury.matchesRemaining}g)
                </dd>
              </>
            )}
            <dt>Ammonizioni in diffida</dt>
            <dd>{p.yellowAccum}</dd>
          </dl>
        </Card>
        {mandate && <PersonalityCard player={p} />}
        {mandate && <ImageCard player={p} mandate={mandate} />}
        </div>
        <div className="stack">
          {mandate && <MandateCard mandate={mandate} />}
          {mine && (
          <>
          <Card title="Andamento del livello">
            <LineChart points={evolution} format={(v) => `Livello ${v}`} height={170} />
          </Card>
          <Card title="Rendimento per posizione" flush>
            <div className="table-wrap">
              <table className="compact" data-testid="position-ratings">
                <tbody>
                  {positionRows.map((r) => (
                    <tr key={r.pos}>
                      <td>
                        <PosBadge pos={r.pos} /> <span className="small">{POSITION_NAME[r.pos]}</span>
                      </td>
                      <td className="small muted">{r.pos === p.position ? 'Naturale' : p.altPositions?.includes(r.pos) ? 'Alternativa' : r.fit < 0.9 ? 'Fuori ruolo' : 'Adattabile'}</td>
                      <td className="num">
                        <Ovr value={r.rating} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="small muted" style={{ padding: '8px 16px 0' }}>
              Gli attributi pesano in modo diverso in ogni posizione; fuori dalle sue posizioni il giocatore rende meno.
            </p>
          </Card>
          </>
          )}
          {!mine && (
            <Card title="Posizioni">
              <div className="row" style={{ flexWrap: 'wrap' }}>
                <PosBadge pos={p.position} /> <span className="small">{POSITION_NAME[p.position]}</span>
                {p.altPositions?.map((a) => (
                  <span key={a} className="row small muted">
                    <PosBadge pos={a} /> {POSITION_NAME[a]}
                  </span>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>

      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <Card title="Statistiche per stagione" flush>
          <div className="table-wrap">
            <table data-testid="player-seasons" className="compact">
              <thead>
                <tr>
                  <th>Stagione</th>
                  <th>Squadra</th>
                  <th>Comp.</th>
                  <th className="num">PG</th>
                  <th className="num">Gol</th>
                  <th className="num">Ass.</th>
                  {p.role === 'POR' && <th className="num">Inviolata</th>}
                  <th className="num">Voto</th>
                </tr>
              </thead>
              <tbody>
                {seasons.map((s) => (
                  <tr key={`${s.season}-${s.teamId}-${s.comp}`}>
                    <td>{seasonLabel(s.season)}</td>
                    <td>
                      <TeamLink team={game.teams[s.teamId]} short size={16} />
                    </td>
                    <td className="small muted">{isEuroComp(s.comp) ? EURO_BY_ID[s.comp].short : (LEAGUE_BY_ID[leagueOfCompetition(s.comp)]?.short ?? s.comp)}</td>
                    <td className="num">{s.t.appearances}</td>
                    <td className="num">{s.t.goals}</td>
                    <td className="num">{s.t.assists}</td>
                    {p.role === 'POR' && <td className="num">{s.t.cleanSheets}</td>}
                    <td className="num">{s.t.appearances ? s.t.avgRating.toFixed(2) : '–'}</td>
                  </tr>
                ))}
                {(seasons.length > 1 || o) && (
                  <tr className="total-row">
                    <td>Carriera</td>
                    <td />
                    <td />
                    <td className="num">{career.appearances}</td>
                    <td className="num">{career.goals}</td>
                    <td className="num">{career.assists}</td>
                    {p.role === 'POR' && <td className="num">{career.cleanSheets}</td>}
                    <td className="num">{career.avgRating.toFixed(2)}</td>
                  </tr>
                )}
                {seasons.length === 0 && (
                  <tr>
                    <td colSpan={7} className="muted">
                      Nessuna presenza.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Ultime partite" flush>
          {matches.length === 0 ? (
            <div className="empty">Nessuna partita in questa stagione.</div>
          ) : (
            <table className="compact">
              <tbody>
                {matches.map((m) => {
                  const l = m.players.find((x) => x.playerId === p.id)!;
                  const opp = game.teams[l.teamId === m.homeId ? m.awayId : m.homeId];
                  return (
                    <tr key={m.fixtureId}>
                      <td className="muted">{isEuroComp(m.competitionId) ? EURO_BY_ID[m.competitionId].short : `G${m.round}`}</td>
                      <td>
                        {l.teamId === m.homeId ? 'vs' : '@'} <TeamLink team={opp} short size={16} />
                      </td>
                      <td>
                        <a href={href(`/partita/${m.fixtureId}`)}>
                          {m.homeGoals}-{m.awayGoals}
                        </a>
                      </td>
                      <td className="num">{l.minutes}'</td>
                      <td className="num">{l.goals ? `⚽ ${l.goals}` : ''}</td>
                      <td className="num">
                        <b>{l.rating.toFixed(1)}</b>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <Card title="Storico trasferimenti" flush>
          <div className="table-wrap">
            <table data-testid="player-transfers" className="compact">
              <thead>
                <tr>
                  <th>Stagione</th>
                  <th>Operazione</th>
                  <th>Da</th>
                  <th>A</th>
                  <th className="num">Cifra</th>
                </tr>
              </thead>
              <tbody>
                {moves.map((m, i) => (
                  <tr key={i}>
                    <td>{seasonLabel(m.season)}</td>
                    <td>{moveKind(m)}</td>
                    <td>{m.fromTeamId !== null ? <TeamLink team={game.teams[m.fromTeamId]} short size={16} /> : <span className="muted">Svincolato</span>}</td>
                    <td>{m.toTeamId !== null ? <TeamLink team={game.teams[m.toTeamId]} short size={16} /> : <span className="muted">Svincolato</span>}</td>
                    <td className="num">{m.fee > 0 ? money(m.fee) : m.loan ? '–' : m.fromTeamId !== null && m.toTeamId !== null ? 'Gratis' : '–'}</td>
                  </tr>
                ))}
                <tr>
                  <td>{seasonLabel(p.joinedSeason)}</td>
                  <td colSpan={4} className="muted">
                    {p.moves && p.moves.length > 0 ? 'Inizio carriera' : 'Nessun trasferimento'}
                    {p.squad === 'youth' || (p.history[0]?.age ?? 99) <= 19 ? ', cresciuto nel vivaio' : ''}
                    {p.moves && p.moves.length > 0 && p.moves[0].fromTeamId !== null ? ` al ${game.teams[p.moves[0].fromTeamId].name}` : ''}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Nazionale">
          <dl className="kv">
            <dt>Nazionalità</dt>
            <dd>
              <a href={href('/nazionali')}>
                <Flag regionId={p.regionId} size={16} /> {regionName(p.regionId)}
              </a>
            </dd>
            <dt>Presenze</dt>
            <dd>{p.caps ?? 0}</dd>
            <dt>Gol</dt>
            <dd>{p.intlGoals ?? 0}</dd>
            <dt>Ultima convocazione</dt>
            <dd>{nationSquad ? 'Convocato' : 'Non convocato'}</dd>
            {p.intlAway && (
              <>
                <dt>Ora</dt>
                <dd>Impegnato in Coppa d'Africa</dd>
              </>
            )}
          </dl>
        </Card>
      </div>
    </>
  );
}
