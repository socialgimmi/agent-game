import type { GameState, PlayoffRecord } from '../../engine/types';
import { TeamLink } from './Links';

/** Playoff / playout / barrage bracket, round by round. */
export function Bracket({ game, record }: { game: GameState; record: PlayoffRecord }) {
  const rounds: string[] = [];
  for (const t of record.ties) if (!rounds.includes(t.round)) rounds.push(t.round);
  return (
    <div className="bracket" data-testid="bracket">
      {rounds.map((r) => (
        <div className="bracket-round" key={r}>
          <h3>{r}</h3>
          {record.ties
            .filter((t) => t.round === r)
            .map((t, i) => {
              const played = t.legs.length > 0;
              const homeGoals = played ? t.legs.reduce((s, l) => s + l[0], 0) : '–';
              const awayGoals = played ? t.legs.reduce((s, l) => s + l[1], 0) : '–';
              return (
                <div className="tie" key={i}>
                  <span className={`tie-team ${t.winnerId === t.homeId ? 'win' : ''}`}>
                    <TeamLink team={game.teams[t.homeId]} size={16} />
                    <span className="sc">{homeGoals}</span>
                  </span>
                  <span className={`tie-team ${t.winnerId === t.awayId ? 'win' : ''}`}>
                    <TeamLink team={game.teams[t.awayId]} size={16} />
                    <span className="sc">{awayGoals}</span>
                  </span>
                  <span className="tie-note">
                    {t.legs.map((l) => `${l[0]}-${l[1]}`).join(', ')}
                    {t.note ? ` · ${t.note}` : ''}
                  </span>
                </div>
              );
            })}
        </div>
      ))}
    </div>
  );
}
