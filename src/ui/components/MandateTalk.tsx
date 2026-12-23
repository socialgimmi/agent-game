import { useEffect, useState } from 'react';
import { actionsLeft } from '../../engine/agent/agent';
import { leaveTalk, openTalk, proposalObstacle, proposeMandate, talkChance, talkOf } from '../../engine/agent/approach';
import { personalityOf, promiseObstacle } from '../../engine/agent/people';
import { approachChance, approachObstacle, describeMandate, giftMax, isMinor, legalTerms, nearHomeObstacle, tripCost } from '../../engine/agent/recruit';
import { hasOtherAgent, indemnityFor, otherMandateEnding } from '../../engine/agent/rivals';
import { absoluteWeek } from '../../engine/agent/time';
import { AGENT, LIMITS, MANDATES, PEOPLE, SPONSORS } from '../../engine/config';
import type { MandateTalk, MandateTerms, Player, PromiseKind } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { euro, fullName, percent } from '../format';
import { act } from './act';
import { Modal } from './Page';
import { PRIORITY, PROMISE_LABEL, PROMISES, WISH } from './People';

const seasons = (n: number) => `${n} ${n === 1 ? 'stagione' : 'stagioni'}`;
const careLabel = (minor: boolean) => (minor ? ['Nessuno', 'Tutor scolastico', 'Tutor e visite della famiglia'] : ['Nessuna', 'Di base', 'Completa']);
const DEFAULT_TERMS: MandateTerms = { commission: AGENT.commissionDefault, years: 2 };
const near = (chance: number) => Math.round(chance * 20) * 5;

function Factors({ player, terms }: { player: Player; terms: MandateTerms }) {
  const game = useGame();
  const factors = approachChance(game, player, terms).factors.filter((f) => Math.abs(f.effect) >= 0.01);
  return (
    <dl className="kv">
      {factors.map((f) => (
        <span key={f.label} style={{ display: 'contents' }}>
          <dt className="small">{f.label}</dt>
          <dd className={f.effect > 0 ? 't-good' : 't-bad'}>{f.effect > 0 ? 'a favore' : 'contro'}</dd>
        </span>
      ))}
    </dl>
  );
}

export function CareSelect({ minor, value, onChange }: { minor: boolean; value: number; onChange: (v: number) => void }) {
  return (
    <label className="field">
      {minor ? 'Aiuto per scuola e famiglia' : 'Assistenza personale'}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} data-testid="term-care">
        {MANDATES.care.map((c, i) => (
          <option key={i} value={i}>
            {careLabel(minor)[i]}
            {c.cost > 0 ? ` (${euro(c.cost)} a settimana)` : ''}
          </option>
        ))}
      </select>
      <span className="tiny muted">la paghi tu finché dura il mandato; fa crescere fiducia e morale</span>
    </label>
  );
}

/** Every item of the mandate, within the rules for the player's age. */
function MandateForm({ player, terms, onChange }: { player: Player; terms: MandateTerms; onChange: (t: MandateTerms) => void }) {
  const game = useGame();
  const minor = isMinor(game, player);
  const max = giftMax(player);
  const promises = terms.promises ?? [];
  const toggle = (k: PromiseKind) => onChange({ ...terms, promises: promises.includes(k) ? promises.filter((x) => x !== k) : [...promises, k] });
  const away = minor ? nearHomeObstacle(game, player) : null;
  return (
    <div className="stack" style={{ gap: 14 }}>
      {minor && (
        <div className="notice">
          Ha meno di {AGENT.adultAge} anni: tratti con la famiglia. Il mandato dura {seasons(AGENT.minorMaxYears)} e non prevede commissioni finché è minorenne.
        </div>
      )}
      <div className="filter-grid">
        {!minor && (
          <>
            <label className="field">
              Commissione: {percent(terms.commission)}
              <input type="range" min={AGENT.commissionMin * 100} max={AGENT.commissionMax * 100} step={0.5} value={terms.commission * 100} onChange={(e) => onChange({ ...terms, commission: Number(e.target.value) / 100 })} data-testid="term-commission" />
              <span className="tiny muted">sullo stipendio dei contratti che tratti</span>
            </label>
            <label className="field">
              Durata
              <select value={terms.years} onChange={(e) => onChange({ ...terms, years: Number(e.target.value) })} data-testid="term-years">
                {Array.from({ length: AGENT.mandateMaxYears }, (_, i) => i + 1).map((y) => (
                  <option key={y} value={y}>
                    {seasons(y)}
                  </option>
                ))}
              </select>
              <span className="tiny muted">più è lunga, meno gli piace</span>
            </label>
          </>
        )}
        <label className="field">
          {minor ? 'Contributo per gli studi' : 'Premio alla firma'}: {euro(terms.gift ?? 0)}
          <input type="range" min={0} max={max} step={100} value={terms.gift ?? 0} onChange={(e) => onChange({ ...terms, gift: Number(e.target.value) })} data-testid="term-gift" />
          <span className="tiny muted">lo paghi tu, una volta sola, se firma</span>
        </label>
        <CareSelect minor={minor} value={terms.care ?? 0} onChange={(care) => onChange({ ...terms, care })} />
        {!minor && (
          <label className="field">
            Tua quota massima sugli sponsor
            <select value={terms.sponsorShare ?? SPONSORS.share} onChange={(e) => onChange({ ...terms, sponsorShare: Number(e.target.value) })} data-testid="term-sponsor">
              {MANDATES.sponsorShares.map((s) => (
                <option key={s} value={s}>
                  {percent(s)}
                </option>
              ))}
            </select>
            <span className="tiny muted">se poi ne trattieni di più, perdi fiducia</span>
          </label>
        )}
        {minor && (
          <label className="field">
            Quando compie 18 anni
            <select value={terms.adultCommission ?? ''} onChange={(e) => onChange({ ...terms, adultCommission: e.target.value ? Number(e.target.value) : undefined })} data-testid="term-adult">
              <option value="">Nessun accordo</option>
              {Array.from({ length: Math.round((MANDATES.adult.max - AGENT.commissionMin) * 100) + 1 }, (_, i) => Math.round((AGENT.commissionMin + i / 100) * 100) / 100).map((c) => (
                <option key={c} value={c}>
                  resta con te al {percent(c)}
                </option>
              ))}
            </select>
            <span className="tiny muted">il mandato prosegue di una stagione, se si fida ancora di te</span>
          </label>
        )}
      </div>
      <div className="stack small" style={{ gap: 8 }}>
        {!minor && (
          <label className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <input type="checkbox" checked={!!terms.exit && terms.years > 1} disabled={terms.years < 2} onChange={(e) => onChange({ ...terms, exit: e.target.checked })} data-testid="term-exit" />
            <span>
              Clausola di uscita: a giugno può andarsene se la fiducia è sotto {MANDATES.exit.keepTrust}
              {terms.years < 2 && <span className="muted"> (serve un mandato di almeno 2 stagioni)</span>}
            </span>
          </label>
        )}
        {minor && (
          <label className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <input type="checkbox" checked={!!terms.nearHome && !away} disabled={!!away} onChange={(e) => onChange({ ...terms, nearHome: e.target.checked })} data-testid="term-home" />
            <span>
              Nessun club lontano da casa finché è minorenne
              {away && <span className="muted"> ({away.toLowerCase().replace('.', '')})</span>}
            </span>
          </label>
        )}
        {PROMISES.filter((k) => promiseObstacle(game, player, k) === null).map((k) => (
          <label className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }} key={k}>
            <input type="checkbox" checked={promises.includes(k)} disabled={!promises.includes(k) && promises.length >= PEOPLE.promises.max} onChange={() => toggle(k)} data-testid={`term-promise-${k}`} />
            <span>Prometti: {PROMISE_LABEL[k].toLowerCase()}</span>
          </label>
        ))}
        <span className="tiny muted">Puoi fare al massimo {PEOPLE.promises.max} promesse: se non le mantieni, perdi molta fiducia.</span>
      </div>
    </div>
  );
}

/** Before the trip: what plays for and against, cost and rules. */
function Meeting({ player, onClose }: { player: Player; onClose: () => void }) {
  const game = useGame();
  const obstacle = approachObstacle(game, player);
  const minor = isMinor(game, player);
  const { chance } = approachChance(game, player, DEFAULT_TERMS);
  return (
    <>
      <p className="muted small">
        {minor ? 'Vai a conoscere la famiglia' : 'Incontralo di persona'}: poi potrai trattare su tutte le voci del mandato. Avete {MANDATES.talk.weeks} settimane per accordarvi e {minor ? 'la loro' : 'la sua'} pazienza non è infinita. Se finisce senza accordo, potrai riprovare dalla prossima finestra di mercato.
      </p>
      <Factors player={player} terms={{ commission: AGENT.commissionDefault, years: 1 }} />
      <dl className="kv">
        <dt>Con una proposta normale accetterebbe</dt>
        <dd>
          <b data-testid="chance">circa {near(chance)}%</b>
        </dd>
        <dt>Costo del viaggio</dt>
        <dd>{euro(tripCost(game, player))}</dd>
        <dt>Incontri rimasti questa settimana</dt>
        <dd>
          {actionsLeft(game, 'meeting')} su {LIMITS.meeting}
        </dd>
      </dl>
      {hasOtherAgent(player) && (
        <div className={`notice ${otherMandateEnding(game, player) ? '' : 'warn'}`} data-testid="other-agent">
          {otherMandateEnding(game, player)
            ? 'Il mandato con il suo procuratore è in scadenza: puoi contattarlo secondo le regole.'
            : `Il suo mandato è ancora in corso: contattarlo è contro le regole. Rischi punti di penalità e, se firma, paghi ${euro(indemnityFor(player))} di indennizzo.`}
        </div>
      )}
      {obstacle && <div className="notice warn">{obstacle}</div>}
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button onClick={onClose}>Annulla</button>
        <button className="btn-primary" disabled={!!obstacle} onClick={() => void act((g) => openTalk(g, player.id))} data-testid="propose">
          {minor ? 'Incontra la famiglia' : 'Incontralo'}
        </button>
      </div>
    </>
  );
}

function Negotiation({ player, talk, onClose }: { player: Player; talk: MandateTalk; onClose: () => void }) {
  const game = useGame();
  const minor = isMinor(game, player);
  const [draft, setDraft] = useState<MandateTerms>(talk.counter ?? DEFAULT_TERMS);
  const terms = legalTerms(game, player, draft);
  const obstacle = proposalObstacle(game, player, terms);
  const chance = talkChance(game, talk, terms);
  const who = personalityOf(game, player);
  const left = talk.expiresWeek - absoluteWeek(game);
  const send = async (t: MandateTerms) => {
    await act((g) => proposeMandate(g, player.id, t));
  };
  const counterObstacle = talk.counter ? proposalObstacle(game, player, talk.counter) : null;
  return (
    <div className="stack" style={{ gap: 14 }} data-testid="negotiation">
      <span className="small">
        {minor ? 'La famiglia vuole soprattutto' : 'Per lui conta soprattutto'} <b>{minor ? WISH[who.family.wish] : PRIORITY[who.priority]}</b>.
      </span>
      {talk.log.length > 0 && (
        <div className="notice stack" style={{ margin: 0, gap: 6, alignItems: 'stretch' }} data-testid="mandate-log">
          {talk.log.slice(-4).map((l, i) => (
            <span key={i} className="small">
              <b>{l.who === 'agent' ? 'Tu' : minor ? 'La famiglia' : player.lastName}:</b> {l.text}
            </span>
          ))}
        </div>
      )}
      {talk.counter && (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn-gold" disabled={!!counterObstacle} title={counterObstacle ?? describeMandate(game, player, talk.counter).join(', ')} onClick={() => void send(talk.counter!)} data-testid="accept-counter">
            Accetta le {minor ? 'loro' : 'sue'} condizioni
          </button>
          <button onClick={() => setDraft(talk.counter!)}>Parti da queste</button>
          {counterObstacle && <span className="muted small">{counterObstacle}</span>}
        </div>
      )}
      <MandateForm player={player} terms={draft} onChange={setDraft} />
      <details>
        <summary className="small">Che cosa pesa sulla {minor ? 'loro' : 'sua'} decisione</summary>
        <Factors player={player} terms={terms} />
      </details>
      <div className="notice" data-testid="talk-chance">
        Probabilità che accett{minor ? 'ino' : 'i'} questa proposta: <b>{chance >= 1 ? 'sicura' : chance <= 0 ? 'nessuna, serve di più' : `circa ${Math.max(5, near(chance))}%`}</b>
      </div>
      {talk.patience <= 1 && <span className="chip red" style={{ alignSelf: 'flex-start' }}>Ultima proposta: un altro no chiude la trattativa</span>}
      {obstacle && <div className="notice warn">{obstacle}</div>}
      <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <span className="muted small">{left <= 1 ? 'Decidi entro questa settimana' : `Hai ${left} settimane per accordarti`}</span>
        <span className="spacer" />
        <button className="btn-danger" onClick={() => confirm('Lasciare la trattativa? Potrai riprovarci solo dalla prossima finestra di mercato.') && void act((g) => leaveTalk(g, player.id))}>
          Lascia perdere
        </button>
        <button onClick={onClose}>Ci penso</button>
        <button className="btn-primary" disabled={!!obstacle || chance <= 0} onClick={() => void send(terms)} data-testid="send-mandate">
          Fai la proposta
        </button>
      </div>
    </div>
  );
}

/** The whole path: meeting, proposals, answer. Closes by itself when the negotiation ends. */
export function MandateModal({ player, onClose }: { player: Player; onClose: () => void }) {
  const game = useGame();
  const talk = talkOf(game, player.id);
  const [started, setStarted] = useState(!!talk);
  if (talk && !started) setStarted(true);
  const ended = started && !talk;
  useEffect(() => {
    if (ended) onClose();
  }, [ended, onClose]);
  // Signed, refused or abandoned: the outcome is in the notification.
  if (ended) return null;
  return (
    <Modal title={talk ? `Tratta il mandato di ${fullName(player)}` : `Proponiti a ${fullName(player)}`} onClose={onClose}>
      {talk ? <Negotiation key={talk.log.length} player={player} talk={talk} onClose={onClose} /> : <Meeting player={player} onClose={onClose} />}
    </Modal>
  );
}
