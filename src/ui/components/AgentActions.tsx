import { FileSignature, Handshake, Search, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { AGENT } from '../../engine/config';
import { mandateOf } from '../../engine/agent/agent';
import { askRenewal, loanObstacle, renewalObstacle, searchLoan, searchClubs, searchObstacle } from '../../engine/agent/offers';
import { approachChance, approachObstacle, approachPlayer, dropClient, isMinor, legalTerms, renewMandate, tripCost, type MandateTerms } from '../../engine/agent/recruit';
import { promiseObstacle } from '../../engine/agent/people';
import { hasOtherAgent, indemnityFor, otherMandateEnding } from '../../engine/agent/rivals';
import type { Mandate, Player, PromiseKind } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { euro, fullName, percent, seasonLabel } from '../format';
import { act } from './act';
import { Card, Modal } from './Page';
import { PersonalActions, PROMISE_LABEL, PROMISES, PromiseList } from './People';

export function TrustBar({ value, title = 'Fiducia: quando è troppo bassa il giocatore revoca il mandato' }: { value: number; title?: string }) {
  const v = Math.round(value);
  return (
    <span className="row nowrap" title={title}>
      <span className="fitness">
        <span style={{ width: `${v}%` }} className={v >= 60 ? 'ok' : v >= 30 ? 'mid' : 'low'} />
      </span>
      {v}
    </span>
  );
}

/** Commission and length of a mandate, within the rules for the player's age. */
function TermsForm({ player, terms, onChange }: { player: Player; terms: MandateTerms; onChange: (t: MandateTerms) => void }) {
  const game = useGame();
  if (isMinor(game, player)) {
    return (
      <div className="notice">
        Ha meno di {AGENT.adultAge} anni: serve il consenso della famiglia, il mandato dura {AGENT.minorMaxYears} stagione e non prevede commissioni.
      </div>
    );
  }
  return (
    <div className="form-row" style={{ marginBottom: 12 }}>
      <label className="field">
        Commissione sullo stipendio: {percent(terms.commission)}
        <input
          type="range"
          min={AGENT.commissionMin * 100}
          max={AGENT.commissionMax * 100}
          step={0.5}
          value={terms.commission * 100}
          onChange={(e) => onChange({ ...terms, commission: Number(e.target.value) / 100 })}
          aria-label="Commissione"
        />
      </label>
      <label className="field">
        Durata del mandato
        <select value={terms.years} onChange={(e) => onChange({ ...terms, years: Number(e.target.value) })}>
          {Array.from({ length: AGENT.mandateMaxYears }, (_, i) => i + 1).map((y) => (
            <option key={y} value={y}>
              {y} {y === 1 ? 'stagione' : 'stagioni'}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function ApproachModal({ player, onClose }: { player: Player; onClose: () => void }) {
  const game = useGame();
  const [draft, setDraft] = useState<MandateTerms>({ commission: AGENT.commissionDefault, years: 2 });
  const terms = legalTerms(game, player, draft);
  const { chance, factors } = approachChance(game, player, terms);
  const obstacle = approachObstacle(game, player);
  const propose = async () => {
    await act((g) => approachPlayer(g, player.id, terms));
    onClose();
  };
  return (
    <Modal title={`Proponiti a ${fullName(player)}`} onClose={onClose}>
      <TermsForm player={player} terms={draft} onChange={setDraft} />
      <label className="field" style={{ marginBottom: 12 }}>
        Cosa gli prometti
        <select value={draft.promise ?? ''} onChange={(e) => setDraft({ ...draft, promise: (e.target.value || undefined) as PromiseKind | undefined })} data-testid="promise-select">
          <option value="">Niente</option>
          {PROMISES.filter((k) => promiseObstacle(game, player, k) === null).map((k) => (
            <option key={k} value={k}>
              {PROMISE_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <dl className="kv">
        <dt>Probabilità che accetti</dt>
        <dd>
          <b data-testid="chance">circa {Math.round(chance * 20) * 5}%</b>
        </dd>
        {factors
          .filter((f) => Math.abs(f.effect) >= 0.01)
          .map((f) => (
            <span key={f.label} style={{ display: 'contents' }}>
              <dt className="small">{f.label}</dt>
              <dd className={f.effect > 0 ? 't-good' : 't-bad'}>{f.effect > 0 ? 'a favore' : 'contro'}</dd>
            </span>
          ))}
        <dt>Costo</dt>
        <dd>
          {euro(tripCost(game, player))} di viaggio
        </dd>
      </dl>
      <p className="muted small">Se rifiuta, dovrai aspettare {AGENT.approach.cooldownWeeks} settimane per riprovare.{draft.promise && ' Le promesse si ricordano: se non le mantieni, perdi la sua fiducia.'}</p>
      {hasOtherAgent(player) && (
        <div className={`notice ${otherMandateEnding(game, player) ? '' : 'warn'}`} data-testid="other-agent">
          {otherMandateEnding(game, player)
            ? 'Il mandato con il suo procuratore è in scadenza: puoi contattarlo secondo le regole.'
            : `Il suo mandato è ancora in corso: contattarlo è contro le regole. Rischi punti di penalità e, se firma, paghi ${euro(indemnityFor(player))} di indennizzo.`}
        </div>
      )}
      {obstacle && <div className="notice warn">{obstacle}</div>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button onClick={onClose}>Annulla</button>
        <button className="btn-primary" disabled={!!obstacle} onClick={() => void propose()} data-testid="propose">
          Incontralo
        </button>
      </div>
    </Modal>
  );
}

export function ApproachButton({ player, small }: { player: Player; small?: boolean }) {
  const game = useGame();
  const [open, setOpen] = useState(false);
  const obstacle = approachObstacle(game, player);
  return (
    <>
      <button className={`btn-primary ${small ? 'btn-sm' : ''}`} disabled={!!obstacle} title={obstacle ?? 'Proponigli di rappresentarlo'} onClick={() => setOpen(true)} data-testid="approach">
        <UserPlus size={small ? 13 : 16} /> Proponiti
      </button>
      {!small && obstacle && <span className="muted small">{obstacle}</span>}
      {open && <ApproachModal player={player} onClose={() => setOpen(false)} />}
    </>
  );
}

function RenewMandateModal({ player, mandate, onClose }: { player: Player; mandate: Mandate; onClose: () => void }) {
  const game = useGame();
  const [draft, setDraft] = useState<MandateTerms>({ commission: mandate.commission || AGENT.commissionDefault, years: 2 });
  return (
    <Modal title={`Rinnova il mandato con ${fullName(player)}`} onClose={onClose}>
      <TermsForm player={player} terms={draft} onChange={setDraft} />
      <p className="muted small">Accetta se si fida di te. Una commissione più alta di prima richiede più fiducia.</p>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button onClick={onClose}>Annulla</button>
        <button
          className="btn-primary"
          onClick={async () => {
            await act((g) => renewMandate(g, player.id, legalTerms(game, player, draft)));
            onClose();
          }}
        >
          Proponi il rinnovo
        </button>
      </div>
    </Modal>
  );
}

/** What the agent can do for a client. */
export function ClientActions({ player, small }: { player: Player; small?: boolean }) {
  const game = useGame();
  const [renewing, setRenewing] = useState(false);
  const mandate = mandateOf(game, player.id);
  if (!mandate) return null;
  const size = small ? 'btn-sm' : '';
  const search = searchObstacle(game, player);
  const renewal = renewalObstacle(game, player);
  const loan = loanObstacle(game, player);
  const lastSeason = mandate.expiresSeason <= game.meta.season;
  return (
    <>
      {/* In tables only what can be done now is shown. */}
      {!(small && search) && (
      <button className={size} disabled={!!search} title={search ?? 'Senti quali club sono interessati'} onClick={() => void act((g) => searchClubs(g, player.id))} data-testid="search-clubs">
        <Search size={14} /> Cerca club
      </button>
      )}
      {!(small && renewal) && (
      <button className={size} disabled={!!renewal} title={renewal ?? 'Chiedi al suo club un nuovo contratto'} onClick={() => void act((g) => askRenewal(g, player.id))}>
        <FileSignature size={14} /> Chiedi contratto
      </button>
      )}
      {lastSeason && (
        <button className={`btn-gold ${size}`} onClick={() => setRenewing(true)} title="Il mandato scade a giugno">
          <Handshake size={14} /> Rinnova mandato
        </button>
      )}
      {!small && (
        <>
          <button disabled={!!loan} title={loan ?? 'Cerca un club dove giochi di più fino a giugno'} onClick={() => void act((g) => searchLoan(g, player.id))} data-testid="search-loan">
            Cerca prestito
          </button>
          <PersonalActions player={player} mandate={mandate} />
        </>
      )}
      {!small && (
        <button
          className="btn-danger"
          onClick={() => confirm(`Rinunciare a rappresentare ${fullName(player)}? Perderai le commissioni future sui suoi contratti.`) && void act((g) => dropClient(g, player.id))}
        >
          Chiudi il mandato
        </button>
      )}
      {renewing && <RenewMandateModal player={player} mandate={mandate} onClose={() => setRenewing(false)} />}
    </>
  );
}

export function MandateCard({ mandate }: { mandate: Mandate }) {
  const game = useGame();
  const deal = game.agent.deals.find((d) => d.playerId === mandate.playerId);
  const player = game.players[mandate.playerId];
  const shares = game.agent.sellOns.filter((x) => x.playerId === mandate.playerId);
  return (
    <Card title="Il tuo mandato">
      <dl className="kv">
        <dt>Fiducia</dt>
        <dd>
          <TrustBar value={mandate.trust} />
        </dd>
        <dt>Morale</dt>
        <dd>
          <TrustBar value={mandate.morale} title="Morale: dipende da quanto gioca, da quanto guadagna e da come lo segui" />
        </dd>
        <dt>Scadenza</dt>
        <dd>fine {seasonLabel(mandate.expiresSeason)}</dd>
        <dt>Commissione</dt>
        <dd>{mandate.commission > 0 ? percent(mandate.commission) : 'nessuna (minorenne)'}</dd>
        <dt>Incassi dal contratto attuale</dt>
        <dd>{deal ? `${euro(deal.salary * deal.commission)} a stagione fino al ${seasonLabel(deal.expiresSeason)}` : 'nessuno: non lo hai trattato tu'}</dd>
        <dt>Quota sulla rivendita</dt>
        <dd data-testid="sell-on">
          {shares.length === 0
            ? 'nessuna'
            : shares.map((x) => (
                <div key={x.clubId}>
                  <b>{percent(x.share)}</b> se {game.teams[x.clubId].name} lo vende
                  <div className="tiny muted">circa {euro(player.value * x.share)} al valore attuale</div>
                </div>
              ))}
        </dd>
        {player.contract.role && !player.loan && (
          <>
            <dt>Posto concordato</dt>
            <dd data-testid="agreed-role">{player.contract.role}</dd>
          </>
        )}
      </dl>
      {mandate.promises.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <div className="tiny muted">Le tue promesse</div>
          <PromiseList promises={mandate.promises} />
        </div>
      )}
    </Card>
  );
}
