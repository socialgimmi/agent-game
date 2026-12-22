import { Search, Star } from 'lucide-react';
import { matchesPosition, PositionFilter, positionOrder, type PositionFilterValue } from '../components/PositionFilter';
import { useState } from 'react';
import { askingPrice } from '../../engine/market/negotiation';
import { toggleShortlist } from '../../engine/market/negotiation';
import { joiningSalary } from '../../engine/market/transfers';
import { windowStatus } from '../../engine/market/window';
import { ageOf, playerOvr } from '../../engine/ratings';
import type { Player } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { BidModal } from '../components/BidModal';
import { Ovr, PosBadge, StatusBadges } from '../components/Badges';
import { PlayerCell, TeamLink } from '../components/Links';
import { PageHead, Tabs } from '../components/Page';
import { PotentialCell } from '../components/RosterTable';
import { SortableTable } from '../components/SortableTable';
import { money } from '../format';
import { LeagueBadge } from '../leagues';
import { activeLeagues } from '../../engine/league/game';
import { LEAGUE_BY_ID } from '../../engine/leagues/leagues';
import { REGION_BY_ID } from '../../engine/generator/regions';

type Origin = 'tutti' | 'squadre' | 'vendita' | 'svincolati' | 'osservati';
const MAX_ROWS = 150;

export function MarketPage() {
  const game = useGame();
  const mutate = useGameStore((s) => s.mutate);
  const [origin, setOrigin] = useState<Origin>('tutti');
  const [role, setRole] = useState<PositionFilterValue>('');
  const [maxPrice, setMaxPrice] = useState('');
  const [minOvr, setMinOvr] = useState('');
  const [maxAge, setMaxAge] = useState('');
  const [query, setQuery] = useState('');
  const [league, setLeague] = useState('');
  const [bidFor, setBidFor] = useState<Player | null>(null);
  const userId = game.meta.userTeamId;
  const season = game.meta.season;
  const window = windowStatus(game);
  const shortlist = new Set(game.shortlist);

  const q = query.trim().toLowerCase();
  const max = maxPrice ? Number(maxPrice) * 1_000_000 : Infinity;
  const rows = Object.values(game.players)
    .filter((p) => !p.retired && p.teamId !== userId && p.squad === 'senior')
    .filter((p) =>
      origin === 'tutti'
        ? true
        : origin === 'svincolati'
          ? p.teamId === null
          : origin === 'vendita'
            ? p.transferListed === true
            : origin === 'osservati'
              ? shortlist.has(p.id)
              : p.teamId !== null,
    )
    .filter((p) => matchesPosition(p, role) && playerOvr(p) >= (minOvr ? Number(minOvr) : 0) && askingPrice(game, p) <= max)
    .filter(
      (p) =>
        !league ||
        (p.teamId !== null &&
          (league.length === 2 ? LEAGUE_BY_ID[game.teams[p.teamId].leagueId]?.country === league : game.teams[p.teamId].leagueId === league)),
    )
    .filter((p) => !maxAge || ageOf(p, season) <= Number(maxAge))
    .filter((p) => !q || `${p.firstName} ${p.lastName}`.toLowerCase().includes(q))
    .sort((a, b) => playerOvr(b) - playerOvr(a))
    .slice(0, MAX_ROWS);

  return (
    <>
      <PageHead eyebrow="Mercato" title="Cerca giocatori">
        <span className={`chip ${window.open ? 'green' : 'dim'}`}>
          {window.open ? `Finestra ${window.name} aperta` : 'Finestra chiusa'} · {window.info}
        </span>
      </PageHead>
      <div className="toolbar">
        <Tabs<Origin>
          value={origin}
          onChange={setOrigin}
          options={[
            { id: 'tutti', label: 'Tutti' },
            { id: 'squadre', label: 'Altre squadre' },
            { id: 'vendita', label: 'In vendita' },
            { id: 'svincolati', label: 'Svincolati' },
            { id: 'osservati', label: `Osservati (${game.shortlist.length})` },
          ]}
        />
      </div>
      <div className="toolbar">
        <PositionFilter value={role} onChange={setRole} />
        <select value={league} onChange={(e) => setLeague(e.target.value)} aria-label="Campionato" data-testid="market-league">
          <option value="">Tutti i campionati</option>
          {[...new Set(activeLeagues(game).map((l) => l.country))].map((c) => (
            <optgroup key={c} label={REGION_BY_ID[c]?.name ?? c}>
              <option value={c}>{REGION_BY_ID[c]?.name ?? c} (tutte)</option>
              {activeLeagues(game)
                .filter((l) => l.country === c)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <input
          style={{ width: 130 }}
          placeholder="Prezzo max (mln)"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value.replace(/[^\d.]/g, ''))}
          aria-label="Prezzo massimo"
        />
        <input
          style={{ width: 100 }}
          placeholder="OVR min"
          value={minOvr}
          onChange={(e) => setMinOvr(e.target.value.replace(/\D/g, ''))}
          aria-label="OVR minimo"
        />
        <input
          style={{ width: 100 }}
          placeholder="Età max"
          value={maxAge}
          onChange={(e) => setMaxAge(e.target.value.replace(/\D/g, ''))}
          aria-label="Età massima"
        />
        <span className="row" style={{ position: 'relative' }}>
          <Search size={15} style={{ position: 'absolute', left: 10 }} className="muted" />
          <input
            className="search"
            style={{ paddingLeft: 32 }}
            placeholder="Cerca giocatore"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Cerca"
          />
        </span>
        <span className="muted small">migliori {rows.length} per OVR</span>
      </div>
      <div className="card flush">
        <SortableTable
          rows={rows}
          rowKey={(p) => p.id}
          testId="market-buy"
          columns={[
            {
              key: 'star',
              label: '',
              render: (p) => (
                <button
                  className="icon-btn btn-ghost"
                  onClick={() => void mutate((g) => toggleShortlist(g, p.id))}
                  aria-label="Osserva"
                  title={shortlist.has(p.id) ? 'Togli dagli osservati' : 'Aggiungi agli osservati'}
                >
                  <Star size={16} fill={shortlist.has(p.id) ? 'var(--gold)' : 'none'} color={shortlist.has(p.id) ? 'var(--gold)' : 'currentColor'} />
                </button>
              ),
            },
            {
              key: 'name',
              label: 'Giocatore',
              sort: (p) => p.lastName,
              render: (p) => <PlayerCell game={game} player={p} sub={<span>{ageOf(p, season)} anni</span>} />,
            },
            {
              key: 'role',
              label: 'Ruolo',
              sort: (p) => positionOrder(p),
              render: (p) => <PosBadge pos={p.position} alt={p.altPositions} />,
            },
            {
              key: 'ovr',
              label: 'OVR',
              numeric: true,
              sort: playerOvr,
              render: (p) => <Ovr value={playerOvr(p)} />,
            },
            {
              key: 'pot',
              label: 'Pot.',
              sort: (p) => p.potential,
              render: (p) => <PotentialCell game={game} p={p} />,
            },
            {
              key: 'team',
              label: 'Squadra',
              sort: (p) => (p.teamId === null ? '' : game.teams[p.teamId].name),
              render: (p) =>
                p.teamId === null ? (
                  <span className="badge">Svincolato</span>
                ) : (
                  <span className="row" style={{ gap: 6 }}>
                    <TeamLink team={game.teams[p.teamId]} short size={18} />
                    <LeagueBadge team={game.teams[p.teamId]} />
                  </span>
                ),
            },
            {
              key: 'price',
              label: 'Prezzo',
              numeric: true,
              sort: (p) => askingPrice(game, p),
              render: (p) => <b>{money(askingPrice(game, p))}</b>,
            },
            {
              key: 'salary',
              label: 'Stipendio',
              numeric: true,
              sort: (p) => joiningSalary(game, p, userId),
              render: (p) => money(joiningSalary(game, p, userId)),
            },
            {
              key: 'st',
              label: '',
              render: (p) => (
                <span className="row">
                  <StatusBadges p={p} />
                </span>
              ),
            },
            {
              key: 'buy',
              label: '',
              render: (p) => (
                <button className="btn-sm btn-primary" disabled={p.teamId !== null && !window.open} onClick={() => setBidFor(p)}>
                  {p.teamId === null ? 'Ingaggia' : 'Offerta'}
                </button>
              ),
            },
          ]}
        />
      </div>
      {bidFor && <BidModal player={bidFor} onClose={() => setBidFor(null)} />}
    </>
  );
}
