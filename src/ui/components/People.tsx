import { AlertTriangle, Megaphone } from 'lucide-react';
import { useState } from 'react';
import { PEOPLE } from '../../engine/config';
import { directorOf, relationOf } from '../../engine/agent/directors';
import { eventInfo, makePromise, optionObstacle, personalityOf, promiseObstacle, resolveEvent, rumourObstacle, spreadRumour } from '../../engine/agent/people';
import { absoluteWeek } from '../../engine/agent/time';
import type { AgentEvent, ClientPromise, DirectorStyle, FamilyWish, Mandate, Player, Priority, PromiseKind } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { euro, fullName, weekLabel } from '../format';
import { act } from './act';
import { Card, Modal } from './Page';

const PRIORITY: Record<Priority, string> = { soldi: 'guadagnare bene', minutaggio: 'giocare sempre', citta: 'vivere vicino a casa', gloria: 'vincere in un grande club' };
const WISH: Record<FamilyWish, string> = { casa: 'averlo vicino a casa', soldi: 'uno stipendio migliore', gioco: 'vederlo in campo' };
const ZONE = { N: 'il Nord', C: 'il Centro', S: 'il Sud' };
export const PROMISE_LABEL: Record<PromiseKind, string> = {
  squadra: 'Una nuova squadra',
  minutaggio: 'Più minuti in campo',
  categoria: 'Una categoria superiore',
  stipendio: `Uno stipendio più alto (almeno +${Math.round((PEOPLE.promises.raise - 1) * 100)}%)`,
};
export const PROMISES = Object.keys(PROMISE_LABEL) as PromiseKind[];

const STYLE: Record<DirectorStyle, string> = {
  cordiale: 'cordiale: concede volentieri',
  duro: 'duro: concede poco',
  calcolatore: 'calcolatore: difficile da ingannare',
  impulsivo: 'impulsivo: poca pazienza, ma si sbilancia',
};

const degree = (x: number) => (x >= 75 ? 'molto' : x >= 55 ? 'abbastanza' : x >= 35 ? 'poco' : 'per niente');

/** Character of a client: the agent knows it because he represents him. */
export function PersonalityCard({ player }: { player: Player }) {
  const game = useGame();
  const who = personalityOf(game, player);
  return (
    <Card title="Carattere">
      <dl className="kv" data-testid="personality">
        <dt>Per lui conta soprattutto</dt>
        <dd>{PRIORITY[who.priority]}</dd>
        <dt>Ambizioso</dt>
        <dd>{degree(who.ambition)}</dd>
        <dt>Attaccato alla squadra</dt>
        <dd>{degree(who.loyalty)}</dd>
        <dt>Irascibile</dt>
        <dd>{degree(who.temper)}</dd>
        <dt>Ascolta la famiglia</dt>
        <dd>
          {degree(who.family.influence)} (vuole {WISH[who.family.wish]})
        </dd>
        {who.homeZone && (
          <>
            <dt>Casa sua è</dt>
            <dd>{ZONE[who.homeZone]}</dd>
          </>
        )}
      </dl>
    </Card>
  );
}

export function PromiseList({ promises }: { promises: ClientPromise[] }) {
  const game = useGame();
  return (
    <ul className="stack small" style={{ gap: 4, margin: 0, paddingLeft: 18 }}>
      {promises.map((x) => {
        const left = x.dueWeek - absoluteWeek(game);
        return (
          <li key={x.kind}>
            <b>{PROMISE_LABEL[x.kind]}</b> · ancora {left} {left === 1 ? 'settimana' : 'settimane'}
            {x.kind === 'minutaggio' && x.matches > 0 && ` · titolare in ${x.starts} partite su ${x.matches} (serve la metà)`}
          </li>
        );
      })}
    </ul>
  );
}

function PromiseModal({ player, onClose }: { player: Player; onClose: () => void }) {
  const game = useGame();
  return (
    <Modal title={`Prometti qualcosa a ${fullName(player)}`} onClose={onClose}>
      <p className="muted small">Una promessa alza subito fiducia e morale. Se non la mantieni in tempo perdi molta fiducia e un po’ di reputazione.</p>
      <div className="stack" style={{ gap: 8 }}>
        {PROMISES.map((k) => {
          const obstacle = promiseObstacle(game, player, k);
          return (
            <button key={k} disabled={!!obstacle} title={obstacle ?? ''} onClick={() => void act((g) => makePromise(g, player.id, k)).then(onClose)}>
              {PROMISE_LABEL[k]}
              {obstacle && <span className="muted small"> – {obstacle}</span>}
            </button>
          );
        })}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button onClick={onClose}>Annulla</button>
      </div>
    </Modal>
  );
}

/** Promises and press: the personal side of the work with a client. */
export function PersonalActions({ player, mandate }: { player: Player; mandate: Mandate }) {
  const game = useGame();
  const [promising, setPromising] = useState(false);
  const rumour = rumourObstacle(game, player);
  const full = mandate.promises.length >= PEOPLE.promises.max;
  return (
    <>
      <button disabled={full} title={full ? 'Prima mantieni le promesse già fatte' : ''} onClick={() => setPromising(true)} data-testid="promise">
        Prometti…
      </button>
      <button
        disabled={!!rumour}
        title={rumour ?? 'Fai scrivere ai giornali che più club lo seguono (1 giorno). Può attirare offerte, ma il suo club può scoprire che sei stato tu.'}
        onClick={() => void act((g) => spreadRumour(g, player.id))}
        data-testid="rumour"
      >
        <Megaphone size={14} /> Diffondi una voce
      </button>
      {promising && <PromiseModal player={player} onClose={() => setPromising(false)} />}
    </>
  );
}

/** A situation that waits for a decision. */
export function EventCard({ event }: { event: AgentEvent }) {
  const game = useGame();
  const info = eventInfo(game, event);
  const left = event.expiresWeek - absoluteWeek(game);
  return (
    <Card title={<><AlertTriangle size={16} style={{ verticalAlign: -2 }} /> {info.title}</>}>
      <div className="stack" style={{ gap: 10 }} data-testid="event">
        <p style={{ margin: 0 }}>{info.text}</p>
        {info.options.map((o) => {
          const obstacle = optionObstacle(game, o);
          const price = [o.days ? `${o.days} giorno` : '', o.cost ? euro(o.cost) : ''].filter(Boolean).join(' e ');
          return (
            <div key={o.id} className="row" style={{ flexWrap: 'wrap' }}>
              <button disabled={!!obstacle} title={obstacle ?? ''} onClick={() => void act((g) => resolveEvent(g, event.id, o.id))} data-testid="event-option">
                {o.label}
                {price && ` (${price})`}
              </button>
              <span className="muted small">{obstacle ?? o.hint}</span>
            </div>
          );
        })}
        <span className="muted small">{left <= 1 ? 'Decidi entro questa settimana' : `Hai ${left} settimane per decidere`}</span>
      </div>
    </Card>
  );
}

function relationText(score: number): { text: string; cls: string } {
  if (score >= 30) return { text: 'ottimo rapporto', cls: 'green' };
  if (score >= 8) return { text: 'buon rapporto', cls: 'green' };
  if (score > -8) return { text: 'rapporto neutro', cls: 'dim' };
  if (score > -30) return { text: 'rapporto teso', cls: 'gold' };
  return { text: 'pessimo rapporto', cls: 'red' };
}

export function DirectorLine({ clubId }: { clubId: number }) {
  const game = useGame();
  const ds = directorOf(game, clubId);
  const rel = relationText(relationOf(game, clubId).score);
  return (
    <span className="row small" style={{ flexWrap: 'wrap' }}>
      <span className="muted">
        DS {ds.name}, {STYLE[ds.style]}
      </span>
      <span className={`chip ${rel.cls}`}>{rel.text}</span>
    </span>
  );
}

export function DirectorCard({ clubId }: { clubId: number }) {
  const game = useGame();
  const notes = [...relationOf(game, clubId).notes].reverse();
  return (
    <Card title="Direttore sportivo">
      <div className="stack" style={{ gap: 10 }} data-testid="director">
        <DirectorLine clubId={clubId} />
        {notes.length === 0 ? (
          <span className="muted small">Non avete ancora trattato insieme.</span>
        ) : (
          <ul className="stack small" style={{ gap: 4, margin: 0, paddingLeft: 18 }}>
            {notes.map((n, i) => (
              <li key={i}>
                {n.text} <span className="muted">{weekLabel(n.season, n.week)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
