import { useState } from 'react';
import { AGENT } from '../../engine/config';
import { clientOpinion, maxContractYears, offerIncome, pendingOffers, refuseOffer, requestTerms, signOffer, type Opinion } from '../../engine/agent/offers';
import { absoluteWeek } from '../../engine/agent/time';
import type { ContractOffer, ContractOfferStatus } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { act } from '../components/AgentActions';
import { Crest } from '../components/Crest';
import { PlayerCell, PlayerLink, TeamLink } from '../components/Links';
import { Card, Modal, PageHead } from '../components/Page';
import { euro, money } from '../format';
import { LeagueBadge } from '../leagues';
import { href } from '../router';

const KIND: Record<ContractOffer['kind'], string> = { renewal: 'Rinnovo', firstPro: 'Primo contratto da professionista', transfer: 'Trasferimento', free: 'Ingaggio da svincolato' };
const STATUS: Record<ContractOfferStatus, string> = { pending: 'In attesa', signed: 'Firmata', refused: 'Rifiutata', withdrawn: 'Ritirata', expired: 'Scaduta' };
const OPINION_CLASS: Record<Opinion, string> = { entusiasta: 'green', favorevole: 'green', perplesso: 'gold', contrario: 'red' };
const seasons = (n: number) => `${n} ${n === 1 ? 'stagione' : 'stagioni'}`;

function RequestModal({ offer, onClose }: { offer: ContractOffer; onClose: () => void }) {
  const game = useGame();
  const { mutate, notify } = useGameStore.getState();
  const p = game.players[offer.playerId];
  const [salary, setSalary] = useState(String(offer.salary));
  const [years, setYears] = useState(offer.years);
  const send = async () => {
    const r = await mutate((g) => requestTerms(g, offer.id, Number(salary), years));
    if (r.result === 'accepted') notify('Il club accetta la tua richiesta: ora puoi far firmare il giocatore.');
    else if (r.result === 'raised') notify(r.offer.note ?? 'Il club alza l’offerta.');
    else notify(r.message, 'err');
    if (r.result !== 'invalid') onClose();
  };
  return (
    <Modal title={`Tratta con ${game.teams[offer.clubId].name}`} onClose={onClose}>
      <p className="muted small">
        Offrono {euro(offer.salary)} l’anno per {seasons(offer.years)}. Ogni richiesta costa {AGENT.days.negotiate} giorno; se esageri, il club può ritirarsi.
      </p>
      <div className="form-row" style={{ marginBottom: 14 }}>
        <label className="field">
          Stipendio annuo (€)
          <input inputMode="numeric" value={salary} onChange={(e) => setSalary(e.target.value.replace(/\D/g, ''))} data-testid="ask-salary" />
        </label>
        <label className="field">
          Durata
          <select value={years} onChange={(e) => setYears(Number(e.target.value))}>
            {Array.from({ length: maxContractYears(game, p) }, (_, i) => i + 1).map((y) => (
              <option key={y} value={y}>
                {seasons(y)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button onClick={onClose}>Annulla</button>
        <button className="btn-primary" disabled={!salary || game.agent.time < AGENT.days.negotiate} onClick={() => void send()} data-testid="send-request">
          Fai la richiesta
        </button>
      </div>
    </Modal>
  );
}

function OfferCard({ offer }: { offer: ContractOffer }) {
  const game = useGame();
  const [asking, setAsking] = useState(false);
  const p = game.players[offer.playerId];
  const team = game.teams[offer.clubId];
  const { opinion, reasons } = clientOpinion(game, p, offer);
  const income = offerIncome(game, offer);
  const left = offer.expiresWeek - absoluteWeek(game);
  return (
    <Card>
      <div className="stack" style={{ gap: 12 }} data-testid="offer">
        <div className="row" style={{ flexWrap: 'wrap', gap: 14 }}>
          <Crest team={team} size={46} />
          <span className="stack" style={{ gap: 2 }}>
            <span className="tiny muted">{KIND[offer.kind]}</span>
            <span className="row">
              <b>
                <a href={href(`/squadra/${team.id}`)}>{team.name}</a>
              </b>
              <LeagueBadge team={team} />
            </span>
          </span>
          <span className="spacer" />
          <PlayerCell game={game} player={p} sub={<span>{p.teamId === null ? 'Senza squadra' : `ora ${money(p.contract.salary)} l’anno`}</span>} />
        </div>
        <dl className="kv">
          <dt>Stipendio</dt>
          <dd>
            <b>{euro(offer.salary)}</b> l’anno
          </dd>
          <dt>Durata</dt>
          <dd>{seasons(offer.years)}</dd>
          <dt>Ruolo in squadra</dt>
          <dd>{offer.squadRole}</dd>
          {offer.kind === 'transfer' && (
            <>
              <dt>Cifra concordata tra i club</dt>
              <dd>{euro(offer.fee)}</dd>
            </>
          )}
          <dt>Per te</dt>
          <dd>
            {income.yearly > 0 ? (
              <>
                {euro(income.yearly)} a stagione
                {income.fee > 0 && ` + ${euro(income.fee)} sul trasferimento`}
              </>
            ) : (
              'nessuna commissione (minorenne)'
            )}
          </dd>
        </dl>
        <div className="row small" style={{ flexWrap: 'wrap' }}>
          <span className={`chip ${OPINION_CLASS[opinion]}`}>{p.lastName} è {opinion}</span>
          {reasons.length > 0 && <span className="muted">{reasons.join(', ')}</span>}
        </div>
        {offer.note && <div className="notice" style={{ margin: 0 }}>{offer.note}</div>}
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn-primary" disabled={opinion === 'contrario'} title={opinion === 'contrario' ? 'Il giocatore non vuole firmare a queste condizioni' : ''} onClick={() => void act((g) => signOffer(g, offer.id))} data-testid="sign">
            Accetta e firma
          </button>
          <button disabled={game.agent.time < AGENT.days.negotiate} title={game.agent.time < AGENT.days.negotiate ? 'Non hai più tempo questa settimana' : ''} onClick={() => setAsking(true)} data-testid="ask-more">
            Chiedi di più
          </button>
          <button onClick={() => void act((g) => refuseOffer(g, offer.id))}>Rifiuta</button>
          <span className="spacer" />
          <span className="muted small">{left <= 1 ? 'Ultima settimana per rispondere' : `Ancora ${left} settimane`}</span>
        </div>
      </div>
      {asking && <RequestModal offer={offer} onClose={() => setAsking(false)} />}
    </Card>
  );
}

export function OffersPage() {
  const game = useGame();
  const open = pendingOffers(game);
  const closed = game.agent.offers.filter((o) => o.status !== 'pending' && game.players[o.playerId]).slice(-30).reverse();
  return (
    <>
      <PageHead eyebrow="Agenzia" title="Trattative" />
      {open.length === 0 ? (
        <div className="card empty">
          Nessuna offerta sul tavolo. Dalla pagina <a href={href('/assistiti')}>I miei assistiti</a> puoi proporre un giocatore ai club o chiedere un nuovo contratto alla sua squadra.
        </div>
      ) : (
        <div className="grid grid-2">
          {open.map((o) => (
            <OfferCard key={o.id} offer={o} />
          ))}
        </div>
      )}
      {closed.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <Card title="Offerte chiuse" flush>
            <div className="table-wrap">
              <table className="compact">
                <tbody>
                  {closed.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <PlayerLink player={game.players[o.playerId]} />
                      </td>
                      <td className="small muted">{KIND[o.kind]}</td>
                      <td>
                        <TeamLink team={game.teams[o.clubId]} size={16} />
                      </td>
                      <td className="num">{euro(o.salary)}</td>
                      <td>
                        <span className={`badge ${o.status === 'signed' ? 'green' : ''}`}>
                          {STATUS[o.status]}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
