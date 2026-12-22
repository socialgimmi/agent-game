import { Users } from 'lucide-react';
import { useState } from 'react';
import { clientCapacity, clientsOf, mandateOf } from '../../engine/agent/agent';
import { playerSeasonTotals, type StatTotals } from '../../engine/league/stats';
import { ageOf } from '../../engine/ratings';
import type { Player } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { ClientActions, TrustBar } from '../components/AgentActions';
import { LevelCell, levelOf, PosBadge, PotentialCell, StatusBadges } from '../components/Badges';
import { PlayerCell, TeamLink } from '../components/Links';
import { PageHead, Tabs } from '../components/Page';
import { SortableTable, type Column } from '../components/SortableTable';
import { money, percent, seasonLabel } from '../format';
import { LeagueBadge } from '../leagues';
import { href } from '../router';

type View = 'situazione' | 'statistiche';

/** Numbers of a season, all competitions together. */
function StatsTable({ clients, season }: { clients: Player[]; season: number }) {
  const game = useGame();
  const totals = new Map(clients.map((p) => [p.id, playerSeasonTotals(p, season)]));
  const of = (p: Player) => totals.get(p.id)!;
  const number = (key: string, label: string, title: string, get: (t: StatTotals, p: Player) => number | null): Column<Player> => ({
    key,
    label,
    title,
    numeric: true,
    sort: (p) => get(of(p), p) ?? -1,
    render: (p) => get(of(p), p) ?? <span className="muted">–</span>,
  });
  const keeper = (get: (t: StatTotals) => number) => (t: StatTotals, p: Player) => (p.role === 'POR' ? get(t) : null);
  return (
    <SortableTable
      rows={clients}
      rowKey={(p) => p.id}
      testId="client-stats"
      defaultSort={{ key: 'apps', desc: true }}
      columns={[
        { key: 'name', label: 'Giocatore', sort: (p) => p.lastName, render: (p) => <PlayerCell game={game} player={p} sub={<StatusBadges p={p} season={game.meta.season} />} /> },
        { key: 'role', label: 'Ruolo', render: (p) => <PosBadge pos={p.position} /> },
        { key: 'team', label: 'Squadra', sort: (p) => (p.teamId === null ? '' : game.teams[p.teamId].name), render: (p) => (p.teamId === null ? <span className="badge injury">Senza squadra</span> : <TeamLink team={game.teams[p.teamId]} size={18} />) },
        number('apps', 'PG', 'Presenze', (t) => t.appearances),
        number('starts', 'Tit.', 'Presenze da titolare', (t) => t.starts),
        number('min', 'Min', 'Minuti giocati', (t) => t.minutes),
        number('goals', 'Gol', 'Gol segnati', (t) => t.goals),
        number('assists', 'Assist', 'Assist', (t) => t.assists),
        { key: 'avg', label: 'MV', title: 'Media voto', numeric: true, sort: (p) => of(p).avgRating, render: (p) => (of(p).appearances > 0 ? <b>{of(p).avgRating.toFixed(2).replace('.', ',')}</b> : <span className="muted">–</span>) },
        number('yellow', 'Amm.', 'Ammonizioni', (t) => t.yellowCards),
        number('red', 'Esp.', 'Espulsioni', (t) => t.redCards),
        number('conceded', 'GS', 'Gol subiti (portieri)', keeper((t) => t.goalsConceded)),
        number('clean', 'PI', 'Partite senza subire gol (portieri)', keeper((t) => t.cleanSheets)),
      ]}
    />
  );
}

export function ClientsPage() {
  const game = useGame();
  const season = game.meta.season;
  // In summer the new season has no matches yet: the one just ended is more useful.
  const [view, setView] = useState<View>('situazione');
  const [chosen, setChosen] = useState<number | null>(null);
  const shown = chosen ?? (game.meta.phase === 'offseason' && game.reviews.length > 0 ? season - 1 : season);
  const clients = clientsOf(game);
  const mandate = (p: Player) => mandateOf(game, p.id)!;
  return (
    <>
      <PageHead eyebrow="Agenzia" title="I miei assistiti">
        <span className="chip">
          <Users size={14} /> {clients.length} di {clientCapacity(game.agent)}
        </span>
      </PageHead>
      {clients.length === 0 ? (
        <div className="card empty">
          Non rappresenti ancora nessuno. Vai in <a href={href('/talenti')}>Cerca talenti</a> e proponiti a un giocatore senza procuratore.
        </div>
      ) : (
        <>
        <div className="toolbar">
          <Tabs<View>
            value={view}
            onChange={setView}
            options={[
              { id: 'situazione', label: 'Situazione' },
              { id: 'statistiche', label: 'Statistiche' },
            ]}
          />
          {view === 'statistiche' && (
            <>
              <select value={shown} onChange={(e) => setChosen(Number(e.target.value))} aria-label="Stagione" data-testid="stats-season">
                <option value={season}>{seasonLabel(season)} (in corso)</option>
                {game.reviews.length > 0 && <option value={season - 1}>{seasonLabel(season - 1)}</option>}
              </select>
              <span className="muted small">Tutte le competizioni</span>
            </>
          )}
        </div>
        <div className="card flush">
          {view === 'statistiche' ? <StatsTable clients={clients} season={shown} /> : <SortableTable
            rows={clients}
            rowKey={(p) => p.id}
            testId="clients"
            defaultSort={{ key: 'ovr', desc: true }}
            columns={[
              { key: 'name', label: 'Giocatore', sort: (p) => p.lastName, render: (p) => <PlayerCell game={game} player={p} sub={<span className="row" style={{ gap: 6 }}>{ageOf(p, season)} anni <StatusBadges p={p} season={season} /></span>} /> },
              { key: 'role', label: 'Ruolo', render: (p) => <PosBadge pos={p.position} /> },
              { key: 'ovr', label: 'Livello', numeric: true, sort: (p) => levelOf(game, p), render: (p) => <LevelCell game={game} p={p} /> },
              { key: 'pot', label: 'Potenziale', render: (p) => <PotentialCell game={game} p={p} /> },
              {
                key: 'team',
                label: 'Squadra',
                sort: (p) => (p.teamId === null ? '' : game.teams[p.teamId].name),
                render: (p) =>
                  p.teamId === null ? (
                    <span className="badge injury">Senza squadra</span>
                  ) : (
                    <span className="row" style={{ gap: 6 }}>
                      <TeamLink team={game.teams[p.teamId]} size={18} />
                      <LeagueBadge team={game.teams[p.teamId]} />
                    </span>
                  ),
              },
              { key: 'apps', label: 'PG', title: 'Presenze in stagione', numeric: true, sort: (p) => playerSeasonTotals(p, season).appearances, render: (p) => playerSeasonTotals(p, season).appearances },
              {
                key: 'contract',
                label: 'Contratto',
                sort: (p) => p.contract.expiresSeason,
                render: (p) =>
                  p.teamId === null ? (
                    '–'
                  ) : (
                    <span className="nowrap">
                      {money(p.contract.salary)}
                      <div className="tiny muted">fine {seasonLabel(p.contract.expiresSeason)}</div>
                    </span>
                  ),
              },
              {
                key: 'mandate',
                label: 'Mandato',
                sort: (p) => mandate(p).expiresSeason,
                render: (p) => (
                  <span className="nowrap">
                    {mandate(p).commission > 0 ? percent(mandate(p).commission) : 'gratuito'}
                    <div className={`tiny ${mandate(p).expiresSeason <= season ? 't-bad' : 'muted'}`}>fine {seasonLabel(mandate(p).expiresSeason)}</div>
                  </span>
                ),
              },
              {
                key: 'trust',
                label: 'Fiducia e morale',
                sort: (p) => mandate(p).trust,
                render: (p) => (
                  <span className="small">
                    <TrustBar value={mandate(p).trust} />
                    <TrustBar value={mandate(p).morale} title="Morale: dipende da quanto gioca, da quanto guadagna e da come lo segui" />
                  </span>
                ),
              },
              { key: 'act', label: '', render: (p) => <span className="stack" style={{ gap: 4 }}><ClientActions player={p} small /></span> },
            ]}
          />}
        </div>
        </>
      )}
      <p className="muted small" style={{ marginTop: 12 }}>
        Dal nome apri la scheda, con tutte le azioni: prestito, promesse, voci sui giornali. Incassi la commissione solo sui contratti che tratti tu: una rata alla firma e una all’inizio di ogni stagione successiva, finché durano contratto e mandato.
      </p>
    </>
  );
}
