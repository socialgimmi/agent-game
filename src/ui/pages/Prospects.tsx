import { Search, Star } from 'lucide-react';
import { useState } from 'react';
import { AGENT, LIMITS } from '../../engine/config';
import { actionsLeft, agentLevel, isLocalClub, worksIn } from '../../engine/agent/agent';
import { approachChance, isWithinReach, playerCountry, toggleShortlist } from '../../engine/agent/recruit';
import { hasOtherAgent, otherMandateEnding, rivalById } from '../../engine/agent/rivals';
import { REGION_BY_ID } from '../../engine/generator/regions';
import { activeLeagues } from '../../engine/league/game';
import { LEAGUE_BY_ID } from '../../engine/leagues/leagues';
import { ageOf } from '../../engine/ratings';
import type { Player } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { ApproachButton } from '../components/AgentActions';
import { LevelCell, levelOf, PosBadge, PotentialCell, potentialOf } from '../components/Badges';
import { PlayerCell, RivalLink, TeamLink } from '../components/Links';
import { PageHead, Tabs } from '../components/Page';
import { matchesPosition, PositionFilter, positionOrder, type PositionFilterValue } from '../components/PositionFilter';
import { SortableTable } from '../components/SortableTable';
import { LEVEL_LABEL, seasonLabel } from '../format';
import { LeagueBadge } from '../leagues';

type View = 'liberi' | 'altri' | 'svincolati' | 'scadenza' | 'preferiti';
const MAX_ROWS = 100;

export function ProspectsPage() {
  const game = useGame();
  const mutate = useGameStore((s) => s.mutate);
  const agent = game.agent;
  const season = game.meta.season;
  const [view, setView] = useState<View>('liberi');
  const [role, setRole] = useState<PositionFilterValue>('');
  const [league, setLeague] = useState('');
  const [maxAge, setMaxAge] = useState('');
  const [query, setQuery] = useState('');
  const [nearby, setNearby] = useState(false);
  const shortlist = new Set(game.shortlist);
  const level = agentLevel(agent);
  const leagues = activeLeagues(game).filter((l) => worksIn(agent, l.country));

  const q = query.trim().toLowerCase();
  const found = Object.values(game.players)
    .filter((p) => (view === 'preferiti' ? shortlist.has(p.id) && !p.retired : isWithinReach(game, p) && (view === 'altri' ? hasOtherAgent(p) : p.agentId == null)))
    .filter((p) => view !== 'svincolati' || p.teamId === null)
    .filter((p) => view !== 'scadenza' || (p.teamId !== null && p.contract.expiresSeason <= season))
    .filter((p) => matchesPosition(p, role) && (!maxAge || ageOf(p, season) <= Number(maxAge)) && (!q || `${p.firstName} ${p.lastName}`.toLowerCase().includes(q)))
    .filter((p) => !league || (p.teamId !== null && game.teams[p.teamId].leagueId === league))
    .filter((p) => !nearby || (p.teamId !== null ? isLocalClub(agent, game.teams[p.teamId]) : playerCountry(game, p) === agent.country))
    .sort((a, b) => a.id - b.id);
  const chance = (p: Player) => approachChance(game, p, { commission: AGENT.commissionDefault, years: 1 }).chance;

  return (
    <>
      <PageHead eyebrow={`${LEVEL_LABEL[level.id]} · ${level.abroad ? 'tutti i paesi' : REGION_BY_ID[agent.country]?.name}`} title="Cerca talenti" />
      <div className="toolbar">
        <Tabs<View>
          value={view}
          onChange={setView}
          options={[
            { id: 'liberi', label: 'Senza procuratore' },
            { id: 'scadenza', label: 'In scadenza' },
            { id: 'svincolati', label: 'Senza squadra' },
            { id: 'altri', label: 'Con altri procuratori' },
            { id: 'preferiti', label: `Preferiti (${game.shortlist.length})` },
          ]}
        />
      </div>
      <div className="toolbar">
        <PositionFilter value={role} onChange={setRole} />
        <select value={league} onChange={(e) => setLeague(e.target.value)} aria-label="Campionato">
          <option value="">Tutti i campionati</option>
          {[...new Set(leagues.map((l) => l.country))].map((c) => (
            <optgroup key={c} label={REGION_BY_ID[c]?.name ?? c}>
              {leagues
                .filter((l) => l.country === c)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {LEAGUE_BY_ID[l.id].name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <input style={{ width: 90 }} placeholder="Età max" value={maxAge} onChange={(e) => setMaxAge(e.target.value.replace(/\D/g, ''))} aria-label="Età massima" />
        <span className="row" style={{ position: 'relative' }}>
          <Search size={15} style={{ position: 'absolute', left: 10 }} className="muted" />
          <input className="search" style={{ paddingLeft: 32 }} placeholder="Cerca giocatore" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Cerca" />
        </span>
        <label className="row small">
          <input type="checkbox" checked={nearby} onChange={(e) => setNearby(e.target.checked)} /> Vicino a {agent.city}
        </label>
        <span className="muted small">{found.length > MAX_ROWS ? `primi ${MAX_ROWS} di ${found.length}` : `${found.length} giocatori`}</span>
      </div>
      <p className="muted small">
        {view === 'altri' && <>Contattare chi ha un mandato ancora in corso è contro le regole: rischi punti di penalità e paghi un indennizzo. </>}
        I più facili da sistemare sono i giocatori senza squadra o con il contratto in scadenza: puoi trattare subito, anche a mercato chiuso. Livello e potenziale sono stime: guardali dal vivo per conoscerli meglio. Premi il titolo di una colonna per ordinare tutti i giocatori trovati. Incontri ancora possibili questa settimana: <b data-testid="meetings-left">{actionsLeft(game, 'meeting')} su {LIMITS.meeting}</b>.
      </p>
      <div className="card flush">
        {found.length === 0 ? (
          <div className="empty">{view === 'preferiti' ? 'Nessun preferito: usa la stella accanto a un giocatore.' : 'Nessun giocatore con questi filtri.'}</div>
        ) : (
          <SortableTable
            rows={found}
            maxRows={MAX_ROWS}
            defaultSort={{ key: 'ovr', desc: true }}
            rowKey={(p) => p.id}
            testId="prospects"
            columns={[
              {
                key: 'star',
                label: '',
                render: (p) => (
                  <button className="icon-btn btn-ghost" onClick={() => void mutate((g) => toggleShortlist(g, p.id))} aria-label="Preferito" title={shortlist.has(p.id) ? 'Togli dai preferiti' : 'Aggiungi ai preferiti'}>
                    <Star size={16} fill={shortlist.has(p.id) ? 'var(--gold)' : 'none'} color={shortlist.has(p.id) ? 'var(--gold)' : 'currentColor'} />
                  </button>
                ),
              },
              { key: 'name', label: 'Giocatore', sort: (p) => p.lastName, render: (p) => <PlayerCell game={game} player={p} /> },
              { key: 'age', label: 'Età', numeric: true, sort: (p) => ageOf(p, season), render: (p) => ageOf(p, season) },
              { key: 'role', label: 'Ruolo', sort: (p) => positionOrder(p), render: (p) => <PosBadge pos={p.position} /> },
              { key: 'ovr', label: 'Livello', title: 'Stima: più scouting, più precisione', numeric: true, sort: (p) => levelOf(game, p), render: (p) => <LevelCell game={game} p={p} /> },
              { key: 'pot', label: 'Potenziale', title: 'Stima: più scouting, più precisione', numeric: true, sort: (p) => potentialOf(game, p), render: (p) => <PotentialCell game={game} p={p} /> },
              {
                key: 'team',
                label: 'Squadra',
                sort: (p) => (p.teamId === null ? '' : game.teams[p.teamId].name),
                render: (p) =>
                  p.teamId === null ? (
                    <span className="badge">Senza squadra</span>
                  ) : (
                    <span className="row" style={{ gap: 6 }}>
                      <TeamLink team={game.teams[p.teamId]} size={18} />
                      <LeagueBadge team={game.teams[p.teamId]} />
                    </span>
                  ),
              },
              { key: 'exp', label: 'Contratto', sort: (p) => (p.teamId === null ? 0 : p.contract.expiresSeason), render: (p) => (p.teamId === null ? '–' : seasonLabel(p.contract.expiresSeason)) },
              ...(view === 'altri'
                ? [{ key: 'agent', label: 'Procuratore', sort: (p: Player) => rivalById(game, p.agentId)?.name ?? '', render: (p: Player) => <span className="small"><RivalLink rival={rivalById(game, p.agentId)!} /><div className={`tiny ${otherMandateEnding(game, p) ? 't-good' : 't-bad'}`}>{otherMandateEnding(game, p) ? 'mandato in scadenza' : 'mandato in corso'}</div></span> }]
                : []),
              { key: 'chance', label: 'Accetta', title: `Probabilità con commissione del ${AGENT.commissionDefault * 100}% e mandato di una stagione`, numeric: true, sort: chance, render: (p) => `${Math.round(chance(p) * 20) * 5}%` },
              { key: 'act', label: '', render: (p) => <ApproachButton player={p} small /> },
            ]}
          />
        )}
      </div>
    </>
  );
}
