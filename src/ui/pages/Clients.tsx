import { Users } from 'lucide-react';
import { clientCapacity, clientsOf, mandateOf } from '../../engine/agent/agent';
import { playerSeasonTotals } from '../../engine/league/stats';
import { ageOf } from '../../engine/ratings';
import type { Player } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { ClientActions, TrustBar } from '../components/AgentActions';
import { LevelCell, levelOf, PosBadge, PotentialCell, StatusBadges } from '../components/Badges';
import { PlayerCell, TeamLink } from '../components/Links';
import { PageHead } from '../components/Page';
import { SortableTable } from '../components/SortableTable';
import { money, percent, seasonLabel } from '../format';
import { LeagueBadge } from '../leagues';
import { href } from '../router';

export function ClientsPage() {
  const game = useGame();
  const season = game.meta.season;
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
        <div className="card flush">
          <SortableTable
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
          />
        </div>
      )}
      <p className="muted small" style={{ marginTop: 12 }}>
        Dal nome apri la scheda, con tutte le azioni: prestito, promesse, voci sui giornali. Incassi la commissione solo sui contratti che tratti tu: una rata alla firma e una all’inizio di ogni stagione successiva, finché durano contratto e mandato.
      </p>
    </>
  );
}
