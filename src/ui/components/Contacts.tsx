import { Phone } from 'lucide-react';
import { useState } from 'react';
import { ABOUT_CLIENT, contact, contactChance, contactClients, contactCost, contactName, contactObstacle, contactScore, CONTACT_ACTIONS, reachObstacle } from '../../engine/agent/contacts';
import { actionsLeft } from '../../engine/agent/agent';
import { coachRelationOf, relationOf } from '../../engine/agent/directors';
import { CONTACTS, LIMITS } from '../../engine/config';
import type { ContactAction, ContactKind } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { euro, fullName, weekLabel } from '../format';
import { act } from './act';
import { Card, Modal } from './Page';

const ACTION: Record<ContactAction, { label: string; hint: string }> = {
  chiama: { label: 'Fai una telefonata', hint: 'Un piccolo passo avanti nel rapporto.' },
  pranzo: { label: 'Invita a pranzo', hint: 'Migliora il rapporto più di una telefonata.' },
  chiarisci: { label: 'Chiarisci', hint: 'Se va bene, metà del malumore se ne va.' },
  esigenze: { label: 'Chiedi chi sta cercando', hint: 'Ti dice il reparto da rinforzare e che livello serve.' },
  proposta: { label: 'Proponi un assistito', hint: 'Se il club ne ha bisogno, puoi avere subito un’offerta.' },
  giovani: { label: 'Chiedi dei suoi giovani', hint: 'Ti segnala i ragazzi migliori e le tue stime su di loro migliorano.' },
  spazio: { label: 'Chiedi più spazio', hint: `Se accetta, per ${CONTACTS.space.weeks} settimane un tuo assistito ha più possibilità di giocare. Se rifiuta, si infastidisce.` },
};

export function relationText(score: number): { text: string; cls: string } {
  if (score >= 30) return { text: 'ottimo rapporto', cls: 'green' };
  if (score >= 8) return { text: 'buon rapporto', cls: 'green' };
  if (score > -8) return { text: 'rapporto neutro', cls: 'dim' };
  if (score > -30) return { text: 'rapporto teso', cls: 'gold' };
  return { text: 'pessimo rapporto', cls: 'red' };
}

export function RelationChip({ score }: { score: number }) {
  const { text, cls } = relationText(score);
  return (
    <span className={`chip ${cls}`} title="Da -100 a 100; col tempo torna verso lo zero">
      {text} · {Math.round(score) > 0 ? '+' : ''}
      {Math.round(score)}
    </span>
  );
}

export function RelationNotes({ kind, id }: { kind: ContactKind; id: number }) {
  const game = useGame();
  const notes = [...(kind === 'ds' ? relationOf(game, id) : coachRelationOf(game, id)).notes].reverse();
  if (notes.length === 0) return <span className="muted small">Non avete ancora avuto a che fare.</span>;
  return (
    <ul className="stack small" style={{ gap: 4, margin: 0, paddingLeft: 18 }}>
      {notes.map((n, i) => (
        <li key={i}>
          {n.text} <span className="muted">{weekLabel(n.season, n.week)}</span>
        </li>
      ))}
    </ul>
  );
}

function ActionRow({ kind, id, action }: { kind: ContactKind; id: number; action: ContactAction }) {
  const game = useGame();
  const clients = ABOUT_CLIENT.includes(action) ? contactClients(game, kind, id, action) : [];
  const [chosen, setChosen] = useState<number | null>(null);
  const player = clients.find((p) => p.id === chosen) ?? clients[0];
  const obstacle = contactObstacle(game, kind, id, action);
  const cost = contactCost(game, kind, id, action);
  const chance = contactChance(game, kind, id, action, player);
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button disabled={!!obstacle} title={obstacle ?? ''} onClick={() => void act((g) => contact(g, kind, id, action, player?.id))} data-testid={`contact-${action}`}>
          {ACTION[action].label}
          {cost > 0 && ` (${euro(cost)})`}
        </button>
        {!obstacle && clients.length > 0 && (
          <select value={player?.id} onChange={(e) => setChosen(Number(e.target.value))} aria-label="Assistito">
            {clients.map((p) => (
              <option key={p.id} value={p.id}>
                {fullName(p)}
              </option>
            ))}
          </select>
        )}
        {!obstacle && chance < 1 && <span className="chip dim">riesce al {Math.round(chance * 20) * 5}%</span>}
      </div>
      <span className="muted small">{obstacle ?? ACTION[action].hint}</span>
    </div>
  );
}

export function ContactButton({ kind, id, small }: { kind: ContactKind; id: number; small?: boolean }) {
  const game = useGame();
  const [open, setOpen] = useState(false);
  const obstacle = reachObstacle(game, kind, id);
  return (
    <>
      <button className={small ? 'btn-sm' : undefined} disabled={!!obstacle} title={obstacle ?? ''} onClick={() => setOpen(true)} data-testid="contact">
        <Phone size={14} /> Contatta
      </button>
      {open && (
        <Modal title={contactName(game, kind, id)} onClose={() => setOpen(false)}>
          <div className="stack" style={{ gap: 14 }} data-testid="contact-modal">
            <span>
              <RelationChip score={contactScore(game, kind, id)} />
            </span>
            {CONTACT_ACTIONS[kind]
              .filter((x) => x !== 'chiarisci' || contactScore(game, kind, id) <= CONTACTS.clarify.below)
              .map((x) => (
                <ActionRow key={x} kind={kind} id={id} action={x} />
              ))}
            <RelationNotes kind={kind} id={id} />
            <span className="muted small">
              Persone che puoi ancora contattare questa settimana: {actionsLeft(game, 'contact')} su {LIMITS.contact}.
            </span>
          </div>
        </Modal>
      )}
    </>
  );
}

/** Card for the page of a coach. */
export function CoachRelationCard({ id }: { id: number }) {
  const game = useGame();
  return (
    <Card title="Il vostro rapporto">
      <div className="stack" style={{ gap: 10 }} data-testid="coach-relation">
        <span className="row" style={{ flexWrap: 'wrap' }}>
          <RelationChip score={contactScore(game, 'mister', id)} />
          {!game.agent.over && <ContactButton kind="mister" id={id} small />}
        </span>
        <RelationNotes kind="mister" id={id} />
      </div>
    </Card>
  );
}
