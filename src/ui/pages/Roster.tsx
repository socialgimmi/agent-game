import { Tag } from 'lucide-react';
import { POSITION_LABEL } from '../../engine/positions';
import { loanedOut, squadOf } from '../../engine/league/game';
import { toggleTransferList } from '../../engine/market/negotiation';
import { useGame, useGameStore } from '../../store/gameStore';
import { PlayerCell } from '../components/Links';
import { Card, PageHead } from '../components/Page';
import { RosterTable } from '../components/RosterTable';
import { seasonLabel } from '../format';

export function RosterPage() {
  const game = useGame();
  const mutate = useGameStore((s) => s.mutate);
  const team = game.teams[game.meta.userTeamId];
  const away = loanedOut(game, team.id);
  return (
    <>
      <PageHead eyebrow={team.name} title="Rosa" />
      <RosterTable
        game={game}
        players={squadOf(game, team.id)}
        actions={(p) =>
          p.loan ? null : (
            <button className={`btn-sm ${p.transferListed ? 'btn-gold' : ''}`} onClick={() => void mutate((g) => toggleTransferList(g, p.id))} title="Metti o togli dalla lista trasferimenti">
              <Tag size={13} /> {p.transferListed ? 'In vendita' : 'Vendi'}
            </button>
          )
        }
      />
      {away.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <Card title="In prestito altrove">
            <div className="stack" style={{ gap: 8 }}>
              {away.map((p) => (
                <div key={p.id} className="row">
                  <PlayerCell game={game} player={p} sub={<span>{POSITION_LABEL[p.position]}</span>} />
                  <span className="muted small">
                    presso {game.teams[p.teamId!].name} fino al {seasonLabel(p.loan!.untilSeason)}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
