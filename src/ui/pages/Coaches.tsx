import { useMemo, useState } from 'react';
import { coachAge, coachOvr, freeCoaches, STYLE_LABEL } from '../../engine/coach/coach';
import { LEAGUE_BY_ID } from '../../engine/leagues/leagues';
import type { Coach } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { CoachCell, CoachOvr } from '../components/CoachBits';
import { TeamLink } from '../components/Links';
import { Card, PageHead, Tabs } from '../components/Page';
import { SortableTable, type Column } from '../components/SortableTable';
import { seasonLabel } from '../format';

type View = 'free' | 'employed';

export function CoachesPage() {
  const game = useGame();
  const [view, setView] = useState<View>('employed');
  const [league, setLeague] = useState('all');
  const rows = useMemo(() => {
    if (view === 'free') return freeCoaches(game);
    return Object.values(game.coaches).filter(
      (c) => !c.retired && !c.interim && c.teamId !== null && (league === 'all' || game.teams[c.teamId].leagueId === league),
    );
  }, [game, view, league]);
  const leagues = [...new Set(game.teams.map((t) => t.leagueId))];
  const columns: Column<Coach>[] = [
    {
      key: 'name',
      label: 'Allenatore',
      sort: (c) => c.lastName,
      render: (c) => <CoachCell game={game} coach={c} sub={<span>{coachAge(c, game.meta.season)} anni</span>} />,
    },
    { key: 'ovr', label: 'Val', title: 'Valutazione complessiva', numeric: true, sort: (c) => coachOvr(c), render: (c) => <CoachOvr coach={c} /> },
    { key: 'rep', label: 'Rep', title: 'Reputazione', numeric: true, sort: (c) => c.reputation, render: (c) => c.reputation },
    { key: 'style', label: 'Stile', sort: (c) => c.style, render: (c) => STYLE_LABEL[c.style] },
    { key: 'form', label: 'Moduli', render: (c) => <span className="small">{c.formations.join(', ')}</span> },
    { key: 'tac', label: 'TAT', title: 'Tattica', numeric: true, sort: (c) => c.attrs.tactics, render: (c) => c.attrs.tactics },
    { key: 'you', label: 'GIO', title: 'Sviluppo giovani', numeric: true, sort: (c) => c.attrs.youth, render: (c) => c.attrs.youth },
    ...(view === 'employed'
      ? [{ key: 'team', label: 'Club', sort: (c: Coach) => game.teams[c.teamId!].name, render: (c: Coach) => <TeamLink team={game.teams[c.teamId!]} size={18} /> }]
      : []),
    ...(view === 'employed'
      ? [{ key: 'exp', label: 'Contratto', numeric: true, sort: (c: Coach) => c.contract.expiresSeason, render: (c: Coach) => seasonLabel(c.contract.expiresSeason) }]
      : []),
  ];
  return (
    <>
      <PageHead eyebrow="Mondo" title="Allenatori" />
      <Card
        title={view === 'free' ? 'Senza squadra' : 'In panchina'}
        flush
        action={
          <div className="row">
            {view === 'employed' && (
              <select value={league} onChange={(e) => setLeague(e.target.value)} aria-label="Campionato">
                <option value="all">Tutti i campionati</option>
                {leagues.map((l) => (
                  <option key={l} value={l}>
                    {LEAGUE_BY_ID[l]?.name ?? l}
                  </option>
                ))}
              </select>
            )}
            <Tabs
              value={view}
              onChange={setView}
              options={[
                { id: 'employed', label: 'In panchina' },
                { id: 'free', label: 'Svincolati' },
              ]}
            />
          </div>
        }
      >
        <div className="table-wrap">
          <SortableTable rows={rows} columns={columns} rowKey={(c) => c.id} defaultSort={{ key: 'ovr', desc: true }} testId="coach-market" />
        </div>
      </Card>
    </>
  );
}
