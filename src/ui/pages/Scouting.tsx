import { Eye, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CALENDAR, LIMITS, SCOUTING } from '../../engine/config';
import { actionsLeft, isClient, teamCountryOf, worksIn } from '../../engine/agent/agent';
import { isWithinReach } from '../../engine/agent/recruit';
import { attendTournament, knowledgeOf, matchesToWatch, matchObstacle, nextTournament, tournamentObstacle, travelCostTo, watchMatch } from '../../engine/agent/scouting';
import { absoluteWeek } from '../../engine/agent/time';
import { activeLeagues } from '../../engine/league/game';
import { ageOf } from '../../engine/ratings';
import type { Player } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { act } from '../components/act';
import { ApproachButton } from '../components/AgentActions';
import { LevelCell, levelOf, PosBadge, PotentialCell, potentialOf } from '../components/Badges';
import { PlayerCell, StarButton, TeamLink } from '../components/Links';
import { Card, PageHead } from '../components/Page';
import { SortableTable } from '../components/SortableTable';
import { euro, regionName, weekLabel } from '../format';
import { LeagueBadge } from '../leagues';

const MAX_ROWS = 100;

function Matches() {
  const game = useGame();
  const week = absoluteWeek(game);
  const [league, setLeague] = useState('');
  const matches = matchesToWatch(game);
  const leagues = activeLeagues(game).filter((l) => worksIn(game.agent, l.country));
  // Players each club could offer to the agent: young, free of agents, within his reach.
  const interesting = useMemo(() => {
    const out = new Map<number, number>();
    for (const p of Object.values(game.players)) {
      if (p.teamId === null || p.agentId != null || p.squad !== 'senior' || ageOf(p, game.meta.season) > 23 || !isWithinReach(game, p)) continue;
      out.set(p.teamId, (out.get(p.teamId) ?? 0) + 1);
    }
    return out;
    // The game changes in place: a new week is what matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week]);
  const count = (f: (typeof matches)[number]) => (interesting.get(f.homeId) ?? 0) + (interesting.get(f.awayId) ?? 0);
  const rows = matches
    .filter((f) => !league || game.teams[f.homeId].leagueId === league)
    .sort((a, b) => Number(game.agent.watching.includes(b.id)) - Number(game.agent.watching.includes(a.id)) || count(b) - count(a))
    .slice(0, 40);
  return (
    <Card
      title="Partite di questa settimana"
      flush
      action={
        <select value={league} onChange={(e) => setLeague(e.target.value)} aria-label="Campionato">
          <option value="">Tutti i campionati</option>
          {leagues.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name} ({regionName(l.country)})
            </option>
          ))}
        </select>
      }
    >
      {rows.length === 0 ? (
        <div className="empty">{matches.length === 0 ? 'Nessuna partita questa settimana: puoi osservare un giocatore dalla sua scheda.' : 'Nessuna partita in questo campionato.'}</div>
      ) : (
        <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
          <table className="compact" data-testid="watch-list">
            <thead>
              <tr>
                <th>Partita</th>
                <th className="num" title="Giocatori fino a 23 anni, senza procuratore e alla tua portata">
                  Giovani liberi
                </th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => {
                const booked = game.agent.watching.includes(f.id);
                const obstacle = matchObstacle(game, f);
                return (
                  <tr key={f.id}>
                    <td style={{ whiteSpace: 'normal' }}>
                      <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <TeamLink team={game.teams[f.homeId]} size={16} /> – <TeamLink team={game.teams[f.awayId]} size={16} />
                        <LeagueBadge team={game.teams[f.homeId]} />
                      </span>
                    </td>
                    <td className="num">{count(f)}</td>
                    <td className="num">
                      {booked ? (
                        <span className="badge green">Ci vai</span>
                      ) : (
                        <button className="btn-sm nowrap" disabled={!!obstacle} title={obstacle ?? 'Vedrai i ventidue titolari'} onClick={() => void act((g) => watchMatch(g, f.id))} data-testid="watch">
                          <Eye size={13} /> {euro(travelCostTo(game, teamCountryOf(game.teams[f.homeId]), SCOUTING.matchCost))}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Tournament() {
  const game = useGame();
  const next = nextTournament(game);
  const { week, season } = game.meta;
  const now = next === week;
  const T = SCOUTING.tournament;
  const countries = [...new Set(activeLeagues(game).map((l) => l.country))].filter((c) => worksIn(game.agent, c));
  const [country, setCountry] = useState(game.agent.country);
  const obstacle = tournamentObstacle(game, country);
  return (
    <Card title={<><Trophy size={16} style={{ verticalAlign: -2 }} /> Tornei giovanili</>}>
      <div className="stack" style={{ gap: 10 }}>
        <p style={{ margin: 0 }}>
          {now ? (
            <b>Questa settimana c’è un torneo.</b>
          ) : next === null ? (
            `Il prossimo torneo è tra ${CALENDAR.weeksPerYear - week + T.weeks[0]} settimane.`
          ) : (
            <>
              Il prossimo torneo è {weekLabel(season, next)}, tra {next - week} {next - week === 1 ? 'settimana' : 'settimane'}.
            </>
          )}
        </p>
        <p className="muted small" style={{ margin: 0 }}>
          Vedi {T.players} ragazzi fino a {T.maxAge} anni, spesso i più promettenti. Con un minorenne serve il consenso della famiglia.
        </p>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {countries.length > 1 && (
            <select value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Paese">
              {countries.map((c) => (
                <option key={c} value={c}>
                  {regionName(c)}
                </option>
              ))}
            </select>
          )}
          <button className="btn-primary" disabled={!!obstacle} onClick={() => void act((g) => attendTournament(g, country))} data-testid="tournament">
            Partecipa ({euro(travelCostTo(game, country, T.cost))})
          </button>
          {now && obstacle && <span className="muted small">{obstacle}</span>}
        </div>
      </div>
    </Card>
  );
}

export function ScoutingPage() {
  const game = useGame();
  const season = game.meta.season;
  const now = absoluteWeek(game);
  const seen = Object.keys(game.agent.seen)
    .map((id) => game.players[Number(id)])
    .filter((p): p is Player => !!p && !p.retired);
  const rows = seen.sort((a, b) => game.agent.seen[b.id].w - game.agent.seen[a.id].w || levelOf(game, b) - levelOf(game, a));
  const ago = (p: Player) => now - game.agent.seen[p.id].w;
  return (
    <>
      <PageHead eyebrow="Agenzia" title="Scouting" />
      <p className="muted small">
        Dal vivo le stime diventano più precise: una partita ti mostra i ventidue in campo, una visita (dalla scheda del giocatore) vale di più ma riguarda una persona sola. Con il tempo si dimentica. Questa settimana puoi ancora scegliere {actionsLeft(game, 'match')} partite su {LIMITS.match} e osservare {actionsLeft(game, 'visit')} giocatori su {LIMITS.visit}.
      </p>
      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <Matches />
        <Tournament />
      </div>
      <Card title={`I tuoi appunti (${seen.length})`} flush>
        {rows.length === 0 ? (
          <div className="empty">Non hai ancora osservato nessuno.</div>
        ) : (
          <SortableTable
            rows={rows}
            maxRows={MAX_ROWS}
            rowKey={(p) => p.id}
            testId="notes"
            columns={[
              { key: 'star', label: '', render: (p) => (isClient(p) ? null : <StarButton player={p} />) },
              { key: 'name', label: 'Giocatore', sort: (p) => p.lastName, render: (p) => <PlayerCell game={game} player={p} sub={<span>{ageOf(p, season)} anni</span>} /> },
              { key: 'role', label: 'Ruolo', render: (p) => <PosBadge pos={p.position} /> },
              { key: 'ovr', label: 'Livello', numeric: true, sort: (p) => levelOf(game, p), render: (p) => <LevelCell game={game} p={p} /> },
              { key: 'pot', label: 'Potenziale', numeric: true, sort: (p) => potentialOf(game, p), render: (p) => <PotentialCell game={game} p={p} /> },
              { key: 'team', label: 'Squadra', render: (p) => (p.teamId === null ? <span className="badge">Senza squadra</span> : <TeamLink team={game.teams[p.teamId]} size={18} />) },
              { key: 'n', label: 'Osservato', title: 'Quanto lo conosci', numeric: true, sort: (p) => knowledgeOf(game, p.id), render: (p) => `${Math.max(1, Math.round(knowledgeOf(game, p.id)))}×` },
              { key: 'w', label: 'Ultima volta', sort: (p) => -ago(p), render: (p) => <span className="nowrap small">{ago(p) === 0 ? 'questa settimana' : `${ago(p)} sett. fa`}</span> },
              { key: 'act', label: '', render: (p) => (isClient(p) ? <span className="muted small">tuo assistito</span> : <ApproachButton player={p} small />) },
            ]}
          />
        )}
      </Card>
    </>
  );
}
