import { useState } from 'react';
import { POSITIONS } from '../../engine/types';
import { seasonLeaders, type LeaderRow } from '../../engine/league/stats';
import { isClient } from '../../engine/agent/agent';
import { useGame } from '../../store/gameStore';
import { LevelCell, levelOf, PosBadge } from '../components/Badges';
import { PlayerCell, TeamLink } from '../components/Links';
import { PageHead } from '../components/Page';
import { SortableTable, type Column } from '../components/SortableTable';
import { seasonLabel } from '../format';
import { competitionName, LeaguePicker, homeCompetitionId } from '../leagues';

type Tab = 'marcatori' | 'assist' | 'voti' | 'portieri' | 'disciplina';

export function StatsPage() {
  const game = useGame();
  const [tab, setTab] = useState<Tab>('marcatori');
  const seasons = [...new Set(Object.values(game.players).flatMap((p) => p.stats.map((s) => s.season)))].sort((a, b) => b - a);
  const [season, setSeason] = useState(seasons[0] ?? game.meta.season);
  const [comp, setComp] = useState(() => homeCompetitionId(game));
  const all = seasonLeaders(game, season, comp);
  const minApps = Math.max(1, Math.floor(Math.max(0, ...all.map((r) => r.totals.appearances)) / 3));

  const rows: LeaderRow[] = {
    marcatori: all.filter((r) => r.totals.goals > 0),
    assist: all.filter((r) => r.totals.assists > 0),
    voti: all.filter((r) => r.totals.appearances >= minApps),
    portieri: all.filter((r) => r.player.role === 'POR' && r.totals.minutes > 0),
    disciplina: all.filter((r) => r.totals.yellowCards + r.totals.redCards > 0),
  }[tab];

  const t = (r: LeaderRow) => r.totals;
  const common: Column<LeaderRow>[] = [
    { key: 'name', label: 'Giocatore', sort: (r) => r.player.lastName, render: (r) => <PlayerCell game={game} player={r.player} size={30} /> },
    { key: 'role', label: 'Ruolo', sort: (r) => POSITIONS.indexOf(r.player.position), render: (r) => <PosBadge pos={r.player.position} /> },
    { key: 'team', label: 'Squadra', sort: (r) => game.teams[r.teamId].name, render: (r) => <TeamLink team={game.teams[r.teamId]} short size={18} /> },
    { key: 'ovr', label: 'Livello', title: 'Livello stimato', numeric: true, sort: (r) => levelOf(game, r.player), render: (r) => <LevelCell game={game} p={r.player} /> },
    { key: 'apps', label: 'PG', title: 'Presenze', numeric: true, sort: (r) => t(r).appearances, render: (r) => t(r).appearances },
    { key: 'min', label: 'Min', numeric: true, sort: (r) => t(r).minutes, render: (r) => t(r).minutes },
  ];
  const extra: Record<Tab, Column<LeaderRow>[]> = {
    marcatori: [
      { key: 'goals', label: 'Gol', numeric: true, sort: (r) => t(r).goals, render: (r) => <b>{t(r).goals}</b> },
      { key: 'shots', label: 'Tiri', numeric: true, sort: (r) => t(r).shots, render: (r) => t(r).shots },
      { key: 'assists', label: 'Assist', numeric: true, sort: (r) => t(r).assists, render: (r) => t(r).assists },
    ],
    assist: [
      { key: 'assists', label: 'Assist', numeric: true, sort: (r) => t(r).assists, render: (r) => <b>{t(r).assists}</b> },
      { key: 'goals', label: 'Gol', numeric: true, sort: (r) => t(r).goals, render: (r) => t(r).goals },
    ],
    voti: [{ key: 'rating', label: 'Voto medio', numeric: true, sort: (r) => t(r).avgRating, render: (r) => <b>{t(r).avgRating.toFixed(2)}</b> }],
    portieri: [
      { key: 'cs', label: 'Porta inviolata', numeric: true, sort: (r) => t(r).cleanSheets, render: (r) => <b>{t(r).cleanSheets}</b> },
      { key: 'gc', label: 'Gol subiti', numeric: true, sort: (r) => t(r).goalsConceded, render: (r) => t(r).goalsConceded },
      { key: 'saves', label: 'Parate', numeric: true, sort: (r) => t(r).saves, render: (r) => t(r).saves },
      { key: 'rating', label: 'Voto', numeric: true, sort: (r) => t(r).avgRating, render: (r) => t(r).avgRating.toFixed(2) },
    ],
    disciplina: [
      { key: 'yc', label: 'Amm.', numeric: true, sort: (r) => t(r).yellowCards, render: (r) => <b>{t(r).yellowCards}</b> },
      { key: 'rc', label: 'Esp.', numeric: true, sort: (r) => t(r).redCards, render: (r) => t(r).redCards },
    ],
  };
  const defaultKey = { marcatori: 'goals', assist: 'assists', voti: 'rating', portieri: 'cs', disciplina: 'yc' }[tab];

  return (
    <>
      <PageHead eyebrow={competitionName(comp)} title="Statistiche">
        <LeaguePicker game={game} value={comp} onChange={setComp} />
      </PageHead>
      <div className="toolbar">
        <div className="tabs">
          {(['marcatori', 'assist', 'voti', 'portieri', 'disciplina'] as Tab[]).map((x) => (
            <button key={x} className={tab === x ? 'active' : ''} onClick={() => setTab(x)}>
              {x[0].toUpperCase() + x.slice(1)}
            </button>
          ))}
        </div>
        <select value={season} onChange={(e) => setSeason(Number(e.target.value))} aria-label="Stagione">
          {(seasons.length ? seasons : [game.meta.season]).map((s) => (
            <option key={s} value={s}>
              {seasonLabel(s)}
            </option>
          ))}
        </select>
        {tab === 'voti' && <span className="muted small">Minimo {minApps} presenze</span>}
      </div>
      <div className="card flush">
      <SortableTable
        key={tab}
        rows={rows}
        columns={[...common, ...extra[tab]]}
        rowKey={(r) => r.player.id}
        defaultSort={{ key: defaultKey, desc: true }}
        rowClass={(r) => (isClient(r.player) ? 'user-row' : undefined)}
        testId="stats"
      />
      </div>
    </>
  );
}
