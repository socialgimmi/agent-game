import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { nextRound, seasonFixtures, totalRounds } from '../../engine/league/round';
import { useGame } from '../../store/gameStore';
import { FixtureRow } from '../components/FixtureRow';
import { PageHead } from '../components/Page';
import { clientTeams, competitionName, LeaguePicker, homeCompetitionId } from '../leagues';

export function Schedule() {
  const game = useGame();
  const [comp, setComp] = useState(() => homeCompetitionId(game));
  const rounds = totalRounds(game, comp);
  const [round, setRound] = useState(() => nextRound(game, comp) ?? Math.max(1, rounds));
  const [mineOnly, setMineOnly] = useState(false);
  const clubs = clientTeams(game);
  const fixtures = mineOnly
    ? game.fixtures.filter((f) => f.season === game.meta.season && (clubs.has(f.homeId) || clubs.has(f.awayId))).sort((a, b) => a.day - b.day)
    : seasonFixtures(game, comp).filter((f) => f.round === round);
  const changeComp = (c: string) => {
    setComp(c);
    setRound(nextRound(game, c) ?? Math.max(1, totalRounds(game, c)));
  };

  return (
    <>
      <PageHead eyebrow={competitionName(comp)} title="Calendario">
        <div className="toolbar" style={{ margin: 0 }}>
          {!mineOnly && <LeaguePicker game={game} value={comp} onChange={changeComp} />}
          <label className="row small">
            <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} /> Solo le squadre dei miei assistiti
          </label>
          {!mineOnly && rounds > 0 && (
            <>
              <button className="icon-btn" disabled={round <= 1} onClick={() => setRound(round - 1)} aria-label="Giornata precedente">
                <ChevronLeft size={16} />
              </button>
              <select value={round} onChange={(e) => setRound(Number(e.target.value))} aria-label="Giornata">
                {Array.from({ length: rounds }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    Giornata {i + 1}
                    {i + 1 === rounds / 2 + 1 ? ' (ritorno)' : ''}
                  </option>
                ))}
              </select>
              <button className="icon-btn" disabled={round >= rounds} onClick={() => setRound(round + 1)} aria-label="Giornata successiva">
                <ChevronRight size={16} />
              </button>
            </>
          )}
        </div>
      </PageHead>
      {fixtures.length === 0 ? (
        <div className="card empty">
          {mineOnly && clubs.size === 0 ? 'Nessun tuo assistito ha una squadra.' : 'Il calendario della nuova stagione sarà pronto quando inizierà il campionato.'}
        </div>
      ) : (
        <div className="card flush">
          <div className="table-wrap">
            <table data-testid="fixtures">
              <tbody>
                {fixtures.map((f) => (
                  <FixtureRow key={f.id} game={game} fixture={f} showRound={mineOnly} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
