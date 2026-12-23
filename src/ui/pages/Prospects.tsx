import { Search, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { AGENT, LIMITS } from '../../engine/config';
import { actionsLeft, agentLevel, isClient, isLocalClub, worksIn } from '../../engine/agent/agent';
import { approachChance, isWithinReach, playerCountry } from '../../engine/agent/recruit';
import { knowledgeOf } from '../../engine/agent/scouting';
import { absoluteWeek } from '../../engine/agent/time';
import { hasOtherAgent, otherMandateEnding, rivalById } from '../../engine/agent/rivals';
import { REGION_BY_ID } from '../../engine/generator/regions';
import { activeLeagues } from '../../engine/league/game';
import { LEAGUE_BY_ID } from '../../engine/leagues/leagues';
import { ageOf } from '../../engine/ratings';
import type { Player } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { ApproachButton } from '../components/AgentActions';
import { LevelCell, levelOf, PosBadge, PotentialCell, potentialOf } from '../components/Badges';
import { PlayerCell, RivalLink, StarButton, TeamLink } from '../components/Links';
import { PageHead, Tabs } from '../components/Page';
import { matchesPosition, PositionFilter, positionOrder, type PositionFilterValue } from '../components/PositionFilter';
import { SortableTable } from '../components/SortableTable';
import { LEVEL_LABEL, money, plain, regionName, seasonLabel } from '../format';
import { LeagueBadge } from '../leagues';

type View = 'liberi' | 'tutti' | 'altri' | 'svincolati' | 'scadenza' | 'preferiti';
const MAX_ROWS = 100;
/** From this many letters a name is looked for among all the players, also out of reach. */
const NAME_LETTERS = 3;

interface Filters {
  view: View;
  query: string;
  role: PositionFilterValue;
  league: string;
  nation: string;
  minAge: string;
  maxAge: string;
  minLevel: string;
  minPotential: string;
  minValue: string;
  maxValue: string;
  maxSalary: string;
  contract: '' | 'ora' | 'prossima' | 'dopo';
  squad: '' | 'senior' | 'youth';
  minChance: string;
  nearby: boolean;
  seen: boolean;
  available: boolean;
}

const NO_FILTERS: Omit<Filters, 'view' | 'query'> = { role: '', league: '', nation: '', minAge: '', maxAge: '', minLevel: '', minPotential: '', minValue: '', maxValue: '', maxSalary: '', contract: '', squad: '', minChance: '', nearby: false, seen: false, available: false };
/** Kept while the agent visits a player's page and comes back. */
let remembered: Filters = { view: 'liberi', query: '', ...NO_FILTERS };

/** Filters in use, besides the name. */
function activeFilters(f: Filters): number {
  return (Object.keys(NO_FILTERS) as (keyof typeof NO_FILTERS)[]).filter((k) => f[k] !== NO_FILTERS[k]).length;
}

export function ProspectsPage() {
  const game = useGame();
  const agent = game.agent;
  const season = game.meta.season;
  const now = absoluteWeek(game);
  const [f, setFilters] = useState<Filters>(remembered);
  const [more, setMore] = useState(() => activeFilters(remembered) > 0);
  const change = (patch: Partial<Filters>) => {
    remembered = { ...f, ...patch };
    setFilters(remembered);
  };
  const { view } = f;
  const shortlist = new Set(game.shortlist);
  const level = agentLevel(agent);
  const leagues = activeLeagues(game).filter((l) => worksIn(agent, l.country));

  const words = plain(f.query).split(/\s+/).filter(Boolean);
  const byName = view === 'tutti' && plain(f.query).length >= NAME_LETTERS;
  const atLeast = (text: string, value: () => number) => text === '' || value() >= Number(text);
  const atMost = (text: string, value: () => number) => text === '' || value() <= Number(text);
  const pool = Object.values(game.players).filter((p) => {
    if (p.retired) return false;
    if (view === 'preferiti') return shortlist.has(p.id);
    if (byName) return true;
    return isWithinReach(game, p) && (view === 'tutti' || (view === 'altri' ? hasOtherAgent(p) : p.agentId == null));
  });
  const nations = [...new Set(pool.map((p) => p.regionId))].map((id) => ({ id, name: regionName(id) })).sort((a, b) => a.name.localeCompare(b.name));
  const chance = (p: Player) => approachChance(game, p, { commission: AGENT.commissionDefault, years: 1 }).chance;
  const found = pool
    .filter((p) => view !== 'svincolati' || p.teamId === null)
    .filter((p) => view !== 'scadenza' || (p.teamId !== null && p.contract.expiresSeason <= season))
    .filter((p) => {
      if (words.length === 0) return true;
      const name = plain(`${p.firstName} ${p.lastName}`);
      return words.every((w) => name.includes(w));
    })
    .filter((p) => matchesPosition(p, f.role) && (!f.nation || p.regionId === f.nation) && (!f.league || (p.teamId !== null && game.teams[p.teamId].leagueId === f.league)))
    .filter((p) => atLeast(f.minAge, () => ageOf(p, season)) && atMost(f.maxAge, () => ageOf(p, season)))
    .filter((p) => atLeast(f.minValue, () => p.value / 1000) && atMost(f.maxValue, () => p.value / 1000) && atMost(f.maxSalary, () => (p.teamId === null ? 0 : p.contract.salary / 1000)))
    .filter((p) => !f.contract || (p.teamId !== null && (f.contract === 'ora' ? p.contract.expiresSeason <= season : f.contract === 'prossima' ? p.contract.expiresSeason === season + 1 : p.contract.expiresSeason > season + 1)))
    .filter((p) => !f.squad || (p.teamId !== null && p.squad === f.squad))
    .filter((p) => !f.nearby || (p.teamId !== null ? isLocalClub(agent, game.teams[p.teamId]) : playerCountry(game, p) === agent.country))
    .filter((p) => (!f.seen || knowledgeOf(game, p.id) > 0) && (!f.available || (agent.refusals[p.id] ?? 0) <= now))
    // The slowest ones last. Level and potential are the agent's estimates, never the real values.
    .filter((p) => atLeast(f.minLevel, () => levelOf(game, p)) && atLeast(f.minPotential, () => potentialOf(game, p)) && atLeast(f.minChance, () => chance(p) * 100))
    .sort((a, b) => a.id - b.id);
  const active = activeFilters(f);
  const number = (key: 'minAge' | 'maxAge' | 'minLevel' | 'minPotential' | 'minValue' | 'maxValue' | 'maxSalary', label: string) => (
    <label className="field">
      {label}
      <input inputMode="numeric" value={f[key]} placeholder="–" onChange={(e) => change({ [key]: e.target.value.replace(/\D/g, '').slice(0, 7) })} data-testid={`filter-${key}`} />
    </label>
  );

  return (
    <>
      <PageHead eyebrow={`${LEVEL_LABEL[level.id]} · ${level.abroad ? 'tutti i paesi' : REGION_BY_ID[agent.country]?.name}`} title="Cerca talenti" />
      <div className="toolbar">
        <Tabs<View>
          value={view}
          onChange={(v) => change({ view: v })}
          options={[
            { id: 'liberi', label: 'Senza procuratore' },
            { id: 'tutti', label: 'Tutti' },
            { id: 'scadenza', label: 'In scadenza' },
            { id: 'svincolati', label: 'Senza squadra' },
            { id: 'altri', label: 'Con altri procuratori' },
            { id: 'preferiti', label: `Preferiti (${game.shortlist.length})` },
          ]}
        />
      </div>
      <div className="toolbar">
        <span className="row" style={{ position: 'relative' }}>
          <Search size={15} style={{ position: 'absolute', left: 10 }} className="muted" />
          <input className="search" style={{ paddingLeft: 32, minWidth: 240 }} placeholder="Cerca per nome o cognome" value={f.query} onChange={(e) => change({ query: e.target.value })} aria-label="Cerca per nome" data-testid="filter-name" />
        </span>
        <PositionFilter value={f.role} onChange={(role) => change({ role })} />
        <select value={f.league} onChange={(e) => change({ league: e.target.value })} aria-label="Campionato">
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
        <button aria-expanded={more} onClick={() => setMore(!more)} data-testid="more-filters">
          <SlidersHorizontal size={14} /> {more ? 'Meno filtri' : 'Altri filtri'}
        </button>
        {(active > 0 || f.query) && (
          <button onClick={() => change({ ...NO_FILTERS, query: '' })} data-testid="reset-filters">
            Azzera filtri{active > 0 ? ` (${active})` : ''}
          </button>
        )}
        <span className="muted small" data-testid="found">{found.length > MAX_ROWS ? `primi ${MAX_ROWS} di ${found.length}` : `${found.length} giocatori`}</span>
      </div>
      {more && (
        <div className="card" style={{ marginBottom: 12 }} data-testid="filters">
          <div className="filter-grid">
            {number('minAge', 'Età minima')}
            {number('maxAge', 'Età massima')}
            {number('minLevel', 'Livello minimo (stima)')}
            {number('minPotential', 'Potenziale minimo (stima)')}
            {number('minValue', 'Valore minimo (mila €)')}
            {number('maxValue', 'Valore massimo (mila €)')}
            {number('maxSalary', 'Stipendio massimo (mila €)')}
            <label className="field">
              Nazionalità
              <select value={f.nation} onChange={(e) => change({ nation: e.target.value })} data-testid="filter-nation">
                <option value="">Tutte</option>
                {f.nation && !nations.some((n) => n.id === f.nation) && <option value={f.nation}>{regionName(f.nation)}</option>}
                {nations.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Contratto
              <select value={f.contract} onChange={(e) => change({ contract: e.target.value as Filters['contract'] })}>
                <option value="">Qualsiasi scadenza</option>
                <option value="ora">Scade in questa stagione</option>
                <option value="prossima">Scade nella prossima</option>
                <option value="dopo">Scade più avanti</option>
              </select>
            </label>
            <label className="field">
              Squadra
              <select value={f.squad} onChange={(e) => change({ squad: e.target.value as Filters['squad'] })}>
                <option value="">Prima squadra e vivaio</option>
                <option value="senior">Solo prima squadra</option>
                <option value="youth">Solo vivaio</option>
              </select>
            </label>
            <label className="field">
              Probabilità che accetti
              <select value={f.minChance} onChange={(e) => change({ minChance: e.target.value })}>
                <option value="">Qualsiasi</option>
                {[25, 40, 50, 60, 75].map((x) => (
                  <option key={x} value={x}>
                    almeno il {x}%
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 16, marginTop: 12 }}>
            <label className="row small">
              <input type="checkbox" checked={f.nearby} onChange={(e) => change({ nearby: e.target.checked })} /> Vicino a {agent.city}
            </label>
            <label className="row small">
              <input type="checkbox" checked={f.seen} onChange={(e) => change({ seen: e.target.checked })} /> Già osservati
            </label>
            <label className="row small">
              <input type="checkbox" checked={f.available} onChange={(e) => change({ available: e.target.checked })} data-testid="filter-available" /> Nascondi chi mi ha detto di no
            </label>
          </div>
        </div>
      )}
      <p className="muted small">
        {view === 'altri' && <>Contattare chi ha un mandato ancora in corso è contro le regole: rischi punti di penalità e paghi un indennizzo. </>}
        {view === 'tutti' && <>Scrivi almeno {NAME_LETTERS} lettere del nome per trovare anche i giocatori fuori dalla tua portata. </>}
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
                render: (p) => (isClient(p) ? null : <StarButton player={p} />),
              },
              { key: 'name', label: 'Giocatore', sort: (p) => p.lastName, render: (p) => <PlayerCell game={game} player={p} /> },
              { key: 'age', label: 'Età', numeric: true, sort: (p) => ageOf(p, season), render: (p) => ageOf(p, season) },
              { key: 'role', label: 'Ruolo', sort: (p) => positionOrder(p), render: (p) => <PosBadge pos={p.position} /> },
              { key: 'ovr', label: 'Livello', title: 'Stima: più scouting, più precisione', numeric: true, sort: (p) => levelOf(game, p), render: (p) => <LevelCell game={game} p={p} /> },
              { key: 'pot', label: 'Pot.', title: 'Potenziale, stima: più scouting, più precisione', numeric: true, sort: (p) => potentialOf(game, p), render: (p) => <PotentialCell game={game} p={p} /> },
              {
                key: 'team',
                label: 'Squadra',
                sort: (p) => (p.teamId === null ? '' : game.teams[p.teamId].name),
                render: (p) =>
                  p.teamId === null ? (
                    <span className="badge">Senza squadra</span>
                  ) : (
                    <span className="stack" style={{ gap: 3, alignItems: 'flex-start' }}>
                      <TeamLink team={game.teams[p.teamId]} size={18} />
                      <LeagueBadge team={game.teams[p.teamId]} />
                    </span>
                  ),
              },
              { key: 'value', label: 'Valore', numeric: true, sort: (p) => p.value, render: (p) => <span className="nowrap">{money(p.value)}</span> },
              { key: 'exp', label: 'Scade', title: 'Ultima stagione del contratto', sort: (p) => (p.teamId === null ? 0 : p.contract.expiresSeason), render: (p) => (p.teamId === null ? '–' : seasonLabel(p.contract.expiresSeason)) },
              ...(view === 'altri'
                ? [{ key: 'agent', label: 'Procuratore', sort: (p: Player) => rivalById(game, p.agentId)?.name ?? '', render: (p: Player) => <span className="small"><RivalLink rival={rivalById(game, p.agentId)!} /><div className={`tiny ${otherMandateEnding(game, p) ? 't-good' : 't-bad'}`}>{otherMandateEnding(game, p) ? 'mandato in scadenza' : 'mandato in corso'}</div></span> }]
                : []),
              { key: 'chance', label: 'Accetta', title: `Probabilità con commissione del ${AGENT.commissionDefault * 100}% e mandato di una stagione`, numeric: true, sort: (p) => (isClient(p) ? -1 : chance(p)), render: (p) => (isClient(p) ? '–' : `${Math.round(chance(p) * 20) * 5}%`) },
              { key: 'act', label: '', render: (p) => (isClient(p) ? <span className="chip green">tuo assistito</span> : <ApproachButton player={p} small />) },
            ]}
          />
        )}
      </div>
    </>
  );
}
