import { useState } from 'react';
import { clubPayroll } from '../../engine/finance/finance';
import {
  acceptCounter,
  askingPrice,
  freeAgentAsk,
  loanFee,
  makeBid,
  negotiateFreeAgent,
  negotiationMood,
  playerSalaryTerms,
  requestLoan,
  type BidOutcome,
  type Mood,
} from '../../engine/market/negotiation';
import { joiningSalary, rankInSquad } from '../../engine/market/transfers';
import { isWindowOpen } from '../../engine/market/window';
import { CONTRACTS, MARKET } from '../../engine/config';
import { ageOf, playerOvr } from '../../engine/ratings';
import type { Player } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { Ovr, PosBadge } from './Badges';
import { PlayerCell, TeamLink } from './Links';
import { Modal } from './Page';
import { money } from '../format';

export const MOOD_LABEL: Record<Mood, { text: string; cls: string }> = {
  calm: { text: 'Disposto a trattare', cls: 'green' },
  impatient: { text: 'Si sta spazientendo', cls: 'susp' },
  lastChance: { text: 'Ultima occasione', cls: 'injury' },
  closed: { text: 'Trattativa chiusa', cls: 'injury' },
};

export function MoodBadge({ mood }: { mood: Mood }) {
  return (
    <span className={`badge ${MOOD_LABEL[mood].cls}`} data-testid="mood">
      {MOOD_LABEL[mood].text}
    </span>
  );
}

/** Money input in thousands of euro. */
function MoneyInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <label className="field">
      {label}
      <span className="row">
        <input
          type="number"
          min={0}
          step={50}
          value={Math.round(value / 1000)}
          onChange={(e) => onChange(Math.max(0, Number(e.target.value)) * 1000)}
          style={{ minWidth: 0, width: 150 }}
          aria-label={label}
        />
        <span className="muted">k€ · {money(value)}</span>
      </span>
    </label>
  );
}

export function BidModal({ player, onClose }: { player: Player; onClose: () => void }) {
  const game = useGame();
  const { mutate, notify } = useGameStore.getState();
  const userId = game.meta.userTeamId;
  const user = game.teams[userId];
  const free = player.teamId === null;
  const ask = askingPrice(game, player);
  const [years, setYears] = useState(free ? 2 : 3);
  // What the player asks: transfers depend on the contract length too.
  const salaryAsk = free ? freeAgentAsk(game, player, years) : playerSalaryTerms(game, player, userId, years).ask;
  const [fee, setFee] = useState(free ? 0 : Math.round(player.value / 50_000) * 50_000);
  const [salary, setSalary] = useState(() => joiningSalary(game, player, userId));
  const [outcome, setOutcome] = useState<BidOutcome | null>(null);
  const open = isWindowOpen(game);
  const loanable = !free && !player.loan && player.squad === 'senior' && rankInSquad(game, player) > MARKET.loanMinRank;

  const finish = (o: BidOutcome) => {
    setOutcome(o);
    if (o.result === 'done') {
      notify(`${player.firstName} ${player.lastName} è un nuovo giocatore della tua squadra!`);
      onClose();
    }
  };
  const submit = async () => {
    if (free) {
      finish(await mutate((g) => negotiateFreeAgent(g, player.id, salary, years)));
      return;
    }
    finish(await mutate((g) => makeBid(g, player.id, fee, salary, years)));
  };
  const accept = async () => {
    if (!outcome || outcome.result === 'rejected' || outcome.result === 'done') return;
    const newSalary = outcome.result === 'salary' ? Math.max(salary, outcome.salaryAsk) : salary;
    setSalary(newSalary);
    if (free) finish(await mutate((g) => negotiateFreeAgent(g, player.id, newSalary, years)));
    else finish(await mutate((g) => acceptCounter(g, outcome.offer.id, newSalary)));
  };
  const loan = async () => {
    const r = await mutate((g) => requestLoan(g, player.id));
    notify(r.message, r.ok ? 'ok' : 'err');
    if (r.ok) onClose();
  };

  return (
    <Modal title={free ? 'Ingaggia svincolato' : 'Fai un’offerta'} onClose={onClose}>
      <div className="row">
        <PlayerCell game={game} player={player} size={52} sub={<span>{ageOf(player, game.meta.season)} anni</span>} />
        <span className="spacer" />
        <PosBadge pos={player.position} />
        <Ovr value={playerOvr(player)} />
      </div>
      <dl className="kv">
        {!free && (
          <>
            <dt>Squadra</dt>
            <dd>
              <TeamLink team={game.teams[player.teamId!]} plain />
            </dd>
            <dt>Valore di mercato</dt>
            <dd>{money(player.value)}</dd>
            <dt>Richiesta del club</dt>
            <dd>{money(ask)}</dd>
          </>
        )}
        <dt>Stipendio richiesto</dt>
        <dd>{money(salaryAsk)} / anno</dd>
        <dt>Tua cassa</dt>
        <dd>{money(user.finances.cash)}</dd>
        <dt>Monte ingaggi</dt>
        <dd>
          {money(clubPayroll(game, userId))} / {money(user.finances.wageBudget)}
        </dd>
      </dl>
      {!open && !free && <div className="notice warn">Il mercato è chiuso: puoi ingaggiare solo svincolati.</div>}
      <div className="form-row">
        {!free && <MoneyInput label="Prezzo offerto" value={fee} onChange={setFee} />}
        <MoneyInput label="Stipendio annuo offerto" value={salary} onChange={setSalary} />
        {
          <label className="field">
            Durata
            <select value={years} onChange={(e) => setYears(Number(e.target.value))} aria-label="Durata del contratto" data-testid="bid-years">
              {Array.from({ length: CONTRACTS.maxYears }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {i + 1} {i ? 'anni' : 'anno'}
                </option>
              ))}
            </select>
          </label>
        }
      </div>
      {!outcome && (
        <p className="muted small">
          {free ? 'Il giocatore' : 'Club e giocatore'} hanno un margine di trattativa: puoi offrire meno della richiesta e rilanciare, ma offerte troppo basse
          esauriscono la loro pazienza. I giocatori più anziani preferiscono contratti lunghi, i giovani contratti brevi.
        </p>
      )}
      {outcome && outcome.result !== 'done' && outcome.offer && (
        <div className="row small">
          <span className="muted">Clima della trattativa:</span> <MoodBadge mood={negotiationMood(outcome.offer)} />
        </div>
      )}
      {outcome && outcome.result === 'rejected' && <div className="notice err">{outcome.reason}</div>}
      {outcome && outcome.result === 'countered' && (
        <div className="notice warn">
          Il club non accetta, ma scende a <b>{money(outcome.counterFee)}</b>. Puoi accettare o rilanciare con una nuova offerta.
        </div>
      )}
      {outcome && outcome.result === 'salary' && (
        <div className="notice warn">
          {free ? 'Il giocatore non accetta:' : 'Accordo con il club! Il giocatore però'} chiede <b>{money(outcome.salaryAsk)}</b> l'anno ({years}{' '}
          {years > 1 ? 'anni' : 'anno'}). Accetta o proponi un altro stipendio.
        </div>
      )}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        {loanable && open && (
          <button onClick={() => void loan()} title={`Prestito fino a fine stagione, costo ${money(loanFee(player))}`}>
            Chiedi in prestito ({money(loanFee(player))})
          </button>
        )}
        <span className="spacer" />
        <button className="btn-ghost" onClick={onClose}>
          Annulla
        </button>
        {outcome && (outcome.result === 'countered' || outcome.result === 'salary') && (
          <button onClick={() => void accept()} data-testid="accept-counter">
            {outcome.result === 'countered' ? `Accetta ${money(outcome.counterFee)}` : `Accetta stipendio ${money(outcome.salaryAsk)}`}
          </button>
        )}
        <button
          className="btn-primary"
          disabled={(!open && !free) || (outcome?.result === 'rejected' && !!outcome.offer)}
          onClick={() => void submit()}
          data-testid="send-bid"
        >
          {outcome && outcome.result !== 'rejected' ? 'Rilancia' : free ? 'Proponi contratto' : 'Invia offerta'}
        </button>
      </div>
    </Modal>
  );
}
