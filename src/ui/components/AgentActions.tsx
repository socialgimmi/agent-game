import { FileSignature, Handshake, Search, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { AGENT, MANDATES } from '../../engine/config';
import { mandateOf } from '../../engine/agent/agent';
import { askRenewal, loanObstacle, renewalObstacle, searchLoan, searchClubs, searchObstacle } from '../../engine/agent/offers';
import { talkOf } from '../../engine/agent/approach';
import { approachObstacle, dropClient, isMinor, legalTerms, renewMandate } from '../../engine/agent/recruit';
import type { Mandate, MandateTerms, Player } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { euro, fullName, percent, seasonLabel } from '../format';
import { act } from './act';
import { CareSelect, MandateModal } from './MandateTalk';
import { Card, Modal } from './Page';
import { PersonalActions, PromiseList } from './People';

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

export function ApproachButton({ player, small }: { player: Player; small?: boolean }) {
  const game = useGame();
  const [open, setOpen] = useState(false);
  const talking = talkOf(game, player.id) !== undefined;
  const obstacle = talking ? null : approachObstacle(game, player);
  return (
    <>
      <button className={`btn-primary ${small ? 'btn-sm' : ''}`} disabled={!!obstacle} title={obstacle ?? (talking ? 'Continua la trattativa' : 'Proponigli di rappresentarlo')} onClick={() => setOpen(true)} data-testid="approach">
        <UserPlus size={small ? 13 : 16} /> {talking ? 'Tratta' : 'Proponiti'}
      </button>
      {!small && obstacle && <span className="muted small">{obstacle}</span>}
      {open && <MandateModal player={player} onClose={() => setOpen(false)} />}
    </>
  );
}

function RenewMandateModal({ player, mandate, onClose }: { player: Player; mandate: Mandate; onClose: () => void }) {
  const game = useGame();
  const [draft, setDraft] = useState<MandateTerms>({ commission: mandate.commission || AGENT.commissionDefault, years: 2, care: mandate.care ?? 0 });
  return (
    <Modal title={`Rinnova il mandato con ${fullName(player)}`} onClose={onClose}>
      <TermsForm player={player} terms={draft} onChange={setDraft} />
      <CareSelect minor={isMinor(game, player)} value={draft.care ?? 0} onChange={(care) => setDraft({ ...draft, care })} />
      <p className="muted small">Accetta se si fida di te. Una commissione più alta o meno assistenza di prima richiedono più fiducia.</p>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button onClick={onClose}>Annulla</button>
        <button
          className="btn-primary"
          onClick={async () => {
            await act((g) => renewMandate(g, player.id, { ...legalTerms(game, player, draft), care: draft.care }));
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
        {mandate.adultCommission !== undefined && (
          <>
            <dt>Dai 18 anni</dt>
            <dd>resta con te al {percent(mandate.adultCommission)}</dd>
          </>
        )}
        {mandate.sponsorShare !== undefined && (
          <>
            <dt>Quota massima sugli sponsor</dt>
            <dd>{percent(mandate.sponsorShare)}</dd>
          </>
        )}
        {!!mandate.care && (
          <>
            <dt>Assistenza</dt>
            <dd>{euro(MANDATES.care[mandate.care].cost)} a settimana</dd>
          </>
        )}
        {mandate.exit && (
          <>
            <dt>Clausola di uscita</dt>
            <dd>a giugno, se la fiducia è sotto {MANDATES.exit.keepTrust}</dd>
          </>
        )}
        {mandate.nearHome && (
          <>
            <dt>Accordo con la famiglia</dt>
            <dd>nessun club lontano da casa</dd>
          </>
        )}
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
