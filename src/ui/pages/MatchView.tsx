import { FastForward, Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { GameState, MatchEvent, MatchResult, PlayerMatchLine } from '../../engine/types';
import { cupName, isCupComp } from '../../engine/cup/cup';
import { EURO_BY_ID, isEuroComp } from '../../engine/europe/europe';
import { useGame } from '../../store/gameStore';
import { PosBadge, RoleBadge } from '../components/Badges';
import { Crest } from '../components/Crest';
import { PlayerCell, PlayerLink, TeamLink } from '../components/Links';
import { Card } from '../components/Page';
import { minuteLabel } from '../format';

const ICON: Record<MatchEvent['type'], string> = {
  goal: '⚽',
  penaltyGoal: '⚽',
  ownGoal: '⚽',
  shotSaved: '🧤',
  shotWide: '↗',
  shotBlocked: '⛔',
  yellow: '🟨',
  red: '🟥',
  injury: '✚',
  sub: '⇄',
};
const SHOT_TYPES = new Set<MatchEvent['type']>(['goal', 'penaltyGoal', 'shotSaved', 'shotWide', 'shotBlocked']);
const ON_TARGET = new Set<MatchEvent['type']>(['goal', 'penaltyGoal', 'shotSaved']);
const GOAL_TYPES = new Set<MatchEvent['type']>(['goal', 'penaltyGoal', 'ownGoal']);
const MINOR = new Set<MatchEvent['type']>(['shotSaved', 'shotWide', 'shotBlocked']);

function describe(game: GameState, e: MatchEvent) {
  const p = game.players[e.playerId];
  const o = e.otherPlayerId !== undefined ? game.players[e.otherPlayerId] : undefined;
  const name = p ? <PlayerLink player={p} short /> : '?';
  const other = o ? <PlayerLink player={o} short /> : null;
  switch (e.type) {
    case 'goal':
      return (
        <>
          <b>GOL!</b> {name}
          {other && <span className="muted"> · assist {other}</span>}
        </>
      );
    case 'penaltyGoal':
      return (
        <>
          <b>GOL su rigore!</b> {name}
        </>
      );
    case 'ownGoal':
      return (
        <>
          <b>Autogol</b> di {name}
        </>
      );
    case 'shotSaved':
      return <>Tiro di {name}, parato</>;
    case 'shotWide':
      return <>Tiro di {name}, fuori</>;
    case 'shotBlocked':
      return <>Tiro di {name}, murato</>;
    case 'yellow':
      return <>Ammonito {name}</>;
    case 'red':
      return (
        <>
          Espulso {name}
          {e.secondYellow ? ' (doppia ammonizione)' : ''}
        </>
      );
    case 'injury':
      return (
        <>
          Infortunio per {name}
          {e.injury && <span className="muted"> · {e.injury.type}, {e.injury.matchesRemaining} giornate</span>}
        </>
      );
    case 'sub':
      return (
        <>
          Cambio: entra {other}, esce {name}
        </>
      );
  }
}

/** Ordered list of clock ticks: 1..45, 45+1.., 46..90, 90+1.. */
function buildTicks(events: MatchEvent[]): { minute: number; added?: number }[] {
  const maxAdded = (m: number) => Math.max(0, ...events.filter((e) => e.minute === m && e.added).map((e) => e.added!));
  const ticks: { minute: number; added?: number }[] = [];
  for (let m = 1; m <= 45; m++) ticks.push({ minute: m });
  for (let a = 1; a <= maxAdded(45); a++) ticks.push({ minute: 45, added: a });
  for (let m = 46; m <= 90; m++) ticks.push({ minute: m });
  for (let a = 1; a <= Math.max(maxAdded(90), 2); a++) ticks.push({ minute: 90, added: a });
  return ticks;
}
const key = (e: { minute: number; added?: number }) => e.minute * 100 + (e.added ?? 0);

export function MatchView({ fixtureId, live }: { fixtureId: number; live: boolean }) {
  const game = useGame();
  const fixture = game.fixtures.find((f) => f.id === fixtureId);
  const result = game.results[fixtureId];
  if (!fixture) return <p>Partita non trovata.</p>;
  if (!result) {
    return (
      <Card title={<span className="row"><TeamLink team={game.teams[fixture.homeId]} /> – <TeamLink team={game.teams[fixture.awayId]} /></span>}>
        <p>
          {fixture.result
            ? `Risultato finale ${fixture.result.homeGoals} - ${fixture.result.awayGoals}. Il resoconto dettagliato è disponibile solo per la stagione in corso.`
            : 'Partita non ancora giocata.'}
        </p>
      </Card>
    );
  }
  return <Replay game={game} result={result} live={live} />;
}

function StatBar({ label, home, away, format = String, color }: { label: string; home: number; away: number; format?: (v: number) => string; color: [string, string] }) {
  const total = home + away || 1;
  return (
    <div className="stat-bar">
      <div className="sb-head">
        <span>{format(home)}</span>
        <span>{label}</span>
        <span>{format(away)}</span>
      </div>
      <div className="sb-track">
        <span style={{ flex: home / total || 0.0001, background: color[0] }} />
        <span style={{ flex: away / total || 0.0001, background: color[1] }} />
      </div>
    </div>
  );
}

function Replay({ game, result, live }: { game: GameState; result: MatchResult; live: boolean }) {
  const ticks = useMemo(() => buildTicks(result.events), [result]);
  const [tick, setTick] = useState(live ? 0 : ticks.length);
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(false);
  const [showMinor, setShowMinor] = useState(true);
  const finished = tick >= ticks.length;

  useEffect(() => {
    if (finished || paused) return;
    const id = setTimeout(() => setTick((t) => t + 1), 250 / speed);
    return () => clearTimeout(id);
  }, [tick, finished, paused, speed]);

  const now = finished ? Infinity : key(ticks[Math.max(0, tick - 1)]);
  const shown = result.events.filter((e) => key(e) <= now);
  const home = game.teams[result.homeId];
  const away = game.teams[result.awayId];
  const score = [home.id, away.id].map((id) => shown.filter((e) => GOAL_TYPES.has(e.type) && e.teamId === id).length);
  const count = (teamId: number, set: Set<MatchEvent['type']>) => shown.filter((e) => e.teamId === teamId && set.has(e.type)).length;
  const clock = finished ? 'Finale' : tick === 0 ? 'Fischio d’inizio' : minuteLabel(ticks[tick - 1]);
  // Bar colours: club colours, but readable (no white) and distinct from each other.
  const usable = (c: string) => (['#f4f4f4', '#ffffff'].includes(c.toLowerCase()) ? '#94a3b8' : c);
  const dist = (a: string, b: string) => {
    const x = parseInt(a.slice(1), 16);
    const y = parseInt(b.slice(1), 16);
    return Math.abs((x >> 16) - (y >> 16)) + Math.abs(((x >> 8) & 255) - ((y >> 8) & 255)) + Math.abs((x & 255) - (y & 255));
  };
  const homeBar = usable(home.colors[0]);
  let awayBar = usable(away.colors[0]);
  if (dist(homeBar, awayBar) < 120) awayBar = dist(homeBar, usable(away.colors[1])) >= 120 ? usable(away.colors[1]) : '#64748b';
  const barColors: [string, string] = [homeBar, awayBar];
  const feed = [...shown].reverse().filter((e) => showMinor || !MINOR.has(e.type));

  return (
    <>
      <div className="hero" style={{ ['--h1' as string]: home.colors[0], ['--h2' as string]: away.colors[0] === home.colors[0] ? '#0b1220' : away.colors[0], display: 'block' }} data-testid="scoreboard">
        <div className="scoreboard">
          <div className="sb-team home">
            <span>{home.name}</span>
            <Crest team={home} size={64} />
          </div>
          <div className="sb-score" data-testid="live-score">
            {score[0]} - {score[1]}
          </div>
          <div className="sb-team">
            <Crest team={away} size={64} />
            <span>{away.name}</span>
          </div>
          <div className="sb-clock">
            {isEuroComp(result.competitionId) ? EURO_BY_ID[result.competitionId].short : isCupComp(result.competitionId) ? cupName(result.competitionId.slice(4)) : `Giornata ${result.round}`} · {clock}
          </div>
        </div>
      </div>
      {!finished && (
        <div className="toolbar" style={{ justifyContent: 'center' }}>
          <button onClick={() => setPaused(!paused)}>
            {paused ? <Play size={15} /> : <Pause size={15} />} {paused ? 'Riprendi' : 'Pausa'}
          </button>
          <div className="tabs">
            {[1, 3, 10].map((s) => (
              <button key={s} className={speed === s ? 'active' : ''} onClick={() => setSpeed(s)}>
                ×{s}
              </button>
            ))}
          </div>
          <button className="btn-primary" onClick={() => setTick(ticks.length)}>
            <FastForward size={15} /> Vai alla fine
          </button>
        </div>
      )}
      <div className="grid grid-3">
        <Card title="Statistiche">
          <div className="stat-bars">
            {finished && <StatBar label="Possesso" home={result.home.possession} away={result.away.possession} format={(v) => `${v}%`} color={barColors} />}
            <StatBar label="Tiri" home={count(home.id, SHOT_TYPES)} away={count(away.id, SHOT_TYPES)} color={barColors} />
            <StatBar label="Tiri in porta" home={count(home.id, ON_TARGET)} away={count(away.id, ON_TARGET)} color={barColors} />
            <StatBar label="Ammonizioni" home={count(home.id, new Set(['yellow']))} away={count(away.id, new Set(['yellow']))} color={barColors} />
            <StatBar label="Espulsioni" home={count(home.id, new Set(['red']))} away={count(away.id, new Set(['red']))} color={barColors} />
          </div>
        </Card>
        <Card title="Cronaca" className="span-2" flush action={<label className="row small"><input type="checkbox" checked={showMinor} onChange={(e) => setShowMinor(e.target.checked)} /> Tutti i tiri</label>}>
          <ul className="timeline" data-testid="events">
            {feed.map((e, i) => (
              <li key={`${key(e)}-${i}`} className={GOAL_TYPES.has(e.type) ? 'goal' : MINOR.has(e.type) ? 'minor' : ''}>
                <span className="ev-min">{minuteLabel(e)}</span>
                <span className="ev-icon">{ICON[e.type]}</span>
                <span className="row" style={{ gap: 8 }}>
                  <Crest team={game.teams[e.teamId]} size={16} />
                  <span>{describe(game, e)}</span>
                </span>
                <span className="ev-score">{e.score && GOAL_TYPES.has(e.type) ? `${e.score[0]}-${e.score[1]}` : ''}</span>
              </li>
            ))}
            {feed.length === 0 && <li className="minor">Le squadre entrano in campo…</li>}
          </ul>
        </Card>
      </div>
      {finished && (
        <div className="grid grid-2" style={{ marginTop: 16 }}>
          {[home, away].map((t) => (
            <Card key={t.id} title={<span className="row"><Crest team={t} size={22} /> {t.name}</span>} flush>
              <LinesTable game={game} lines={result.players.filter((l) => l.teamId === t.id)} />
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function LinesTable({ game, lines }: { game: GameState; lines: PlayerMatchLine[] }) {
  return (
    <div className="table-wrap">
      <table className="compact">
        <thead>
          <tr>
            <th>Giocatore</th>
            <th>Ruolo</th>
            <th className="num">Min</th>
            <th className="num">Gol</th>
            <th className="num">Ass.</th>
            <th className="num">Voto</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => {
            const p = game.players[l.playerId];
            return (
              <tr key={l.playerId} className={l.started ? undefined : 'muted'}>
                <td>
                  {p ? <PlayerCell game={game} player={p} size={26} short sub={l.started ? undefined : <span>subentrato</span>} /> : '?'}
                  {l.yellow > 0 && ' 🟨'}
                  {l.red > 0 && ' 🟥'}
                </td>
                <td>
                  {l.pos ? <PosBadge pos={l.pos} /> : <RoleBadge role={l.role} />}
                </td>
                <td className="num">{l.minutes}</td>
                <td className="num">{l.goals || ''}</td>
                <td className="num">{l.assists || ''}</td>
                <td className="num">
                  <b className={l.rating >= 7 ? 't-top' : l.rating < 5.5 ? 't-bad' : ''}>{l.rating.toFixed(1)}</b>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
