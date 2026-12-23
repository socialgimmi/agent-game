import { useState } from 'react';
import { FEDERATION, LIMITS, TALKS } from '../../engine/config';
import { actionsLeft, limitObstacle } from '../../engine/agent/agent';
import { clientOpinion, maxContractYears, offerIncome, pendingOffers, refuseOffer, signOffer, type Opinion } from '../../engine/agent/offers';
import { auctionObstacle, mentionRivals, minClause, packageCost, pressureObstacle, requestTerms, rivalOffers, startAuction, termsOf, termsProblem } from '../../engine/agent/talks';
import { isDoubleMandate, sameRoleClients } from '../../engine/agent/federation';
import { absoluteWeek } from '../../engine/agent/time';
import { SQUAD_ROLES, type ContractOffer, type ContractOfferStatus, type OfferTerms, type SquadRole } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { act } from '../components/act';
import { Crest } from '../components/Crest';
import { PlayerCell, PlayerLink, TeamLink } from '../components/Links';
import { Card, Modal, PageHead } from '../components/Page';
import { ApproachButton } from '../components/AgentActions';
import { DirectorLine } from '../components/People';
import { euro, money, percent } from '../format';
import { LeagueBadge } from '../leagues';
import { href } from '../router';

const KIND: Record<ContractOffer['kind'], string> = { renewal: 'Rinnovo', firstPro: 'Primo contratto da professionista', transfer: 'Trasferimento', free: 'Ingaggio da svincolato', loan: 'Prestito fino a giugno' };
const STATUS: Record<ContractOfferStatus, string> = { pending: 'In attesa', signed: 'Firmata', refused: 'Rifiutata', withdrawn: 'Ritirata', expired: 'Scaduta' };
const OPINION_CLASS: Record<Opinion, string> = { entusiasta: 'green', favorevole: 'green', perplesso: 'gold', contrario: 'red' };
const seasons = (n: number) => `${n} ${n === 1 ? 'stagione' : 'stagioni'}`;

type Field = 'salary' | 'signingBonus' | 'bonus' | 'clause' | 'agentFee';

function RequestModal({ offer, onClose }: { offer: ContractOffer; onClose: () => void }) {
  const game = useGame();
  const { mutate, notify } = useGameStore.getState();
  const p = game.players[offer.playerId];
  const [draft, setDraft] = useState<OfferTerms>(termsOf(offer));
  const [ultimatum, setUltimatum] = useState(false);
  const paid = offerIncome(game, offer).yearly > 0;
  const problem = termsProblem(game, offer, draft);
  const now = packageCost(offer, offer);
  const asked = problem ? now : packageCost(offer, draft);
  const send = async () => {
    const r = await mutate((g) => requestTerms(g, offer.id, draft, ultimatum));
    notify(r.message, r.result === 'accepted' || r.result === 'raised' ? 'ok' : 'err');
    if (r.result !== 'invalid') onClose();
  };
  const field = (k: Field, label: string, hint: string, testId?: string) => (
    <label className="field">
      {label}
      <input inputMode="numeric" value={draft[k] || ''} placeholder="0" onChange={(e) => setDraft({ ...draft, [k]: Number(e.target.value.replace(/\D/g, '')) })} data-testid={testId} />
      <span className="tiny muted">{hint}</span>
    </label>
  );
  return (
    <Modal title={`Tratta con ${game.teams[offer.clubId].name}`} onClose={onClose}>
      <p className="muted small">
        Il club guarda quanto gli costa tutto il pacchetto: se vuoi di più da una parte, puoi rinunciare a qualcosa dall’altra. Puoi fare {LIMITS.request} richieste a settimana in ogni trattativa: te ne restano {actionsLeft(game, 'request', offer.id)}.
      </p>
      <div className="form-row" style={{ marginBottom: 14 }}>
        {field('salary', 'Stipendio annuo (€)', `offerti ${euro(offer.salary)}`, 'ask-salary')}
        <label className="field">
          Durata
          <select value={draft.years} onChange={(e) => setDraft({ ...draft, years: Number(e.target.value) })}>
            {Array.from({ length: maxContractYears(game, p) }, (_, i) => i + 1).map((y) => (
              <option key={y} value={y}>
                {seasons(y)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Ruolo in squadra
          <select value={draft.squadRole} onChange={(e) => setDraft({ ...draft, squadRole: e.target.value as SquadRole })} data-testid="ask-role">
            {SQUAD_ROLES.slice(SQUAD_ROLES.indexOf(offer.naturalRole)).map((r, i) => (
              <option key={r} value={r}>
                {r}
                {i === 0 ? ' (idea del club)' : ''}
              </option>
            ))}
          </select>
          <span className="tiny muted">{offer.naturalRole === 'titolare' ? 'per il club è già un titolare' : 'l’allenatore ne terrà conto, ma se poi non gioca il giocatore ci resterà peggio'}</span>
        </label>
        {field('signingBonus', 'Premio alla firma (€)', 'una volta sola, al giocatore')}
        {field('bonus', 'Bonus presenze (€)', `ogni stagione con almeno ${TALKS.bonusAppearances} presenze`)}
        {field('clause', 'Clausola rescissoria (€)', `almeno ${euro(minClause(offer))}; vuoto = nessuna`)}
        {paid && (
          <>
            {field('agentFee', 'Compenso per te (€)', `oltre il ${percent(TALKS.feeSuspicionFrom)} dello stipendio il giocatore può accorgersene`)}
            <label className="field">
              Tua quota sulla rivendita: {percent(draft.sellOn)}
              <input type="range" min={0} max={TALKS.sellOnMax * 100} step={0.5} value={draft.sellOn * 100} onChange={(e) => setDraft({ ...draft, sellOn: Number(e.target.value) / 100 })} />
              <span className="tiny muted">la incassi se il club lo vende</span>
            </label>
          </>
        )}
      </div>
      <div className="notice" data-testid="package-cost">
        Costo per il club: {euro(now)} l’anno → {euro(asked)} ({asked >= now ? '+' : ''}
        {Math.round((asked / now - 1) * 100)}%)
      </div>
      <label className="row small" style={{ margin: '10px 0' }}>
        <input type="checkbox" checked={ultimatum} onChange={(e) => setUltimatum(e.target.checked)} /> Ultima parola: accettano o la trattativa finisce
      </label>
      {problem && <div className="notice warn">{problem}</div>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button onClick={onClose}>Annulla</button>
        <button className="btn-primary" disabled={!!problem || !!limitObstacle(game, 'request', offer.id)} onClick={() => void send()} data-testid="send-request">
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
  const loan = offer.kind === 'loan';
  const pressure = pressureObstacle(offer);
  const tired = limitObstacle(game, 'request', offer.id);
  const [declared, setDeclared] = useState(false);
  const double = isDoubleMandate(game, offer);
  const crowded = offer.kind === 'free' || offer.kind === 'transfer' || loan ? sameRoleClients(game, p, offer.clubId) : [];
  const real = rivalOffers(game, offer).length > 0;
  const parts = [
    income.yearly > 0 && `${euro(income.yearly)} a stagione`,
    income.signing > 0 && `${euro(income.signing)} sul premio`,
    income.fee > 0 && `${euro(income.fee)} sul trasferimento`,
    income.agentFee > 0 && `${euro(income.agentFee)} dal club`,
  ].filter(Boolean);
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
        <DirectorLine clubId={team.id} />
        <dl className="kv">
          <dt>Stipendio</dt>
          <dd>
            <b>{euro(offer.salary)}</b> l’anno
          </dd>
          <dt>Durata</dt>
          <dd>{loan ? 'fino a giugno, il contratto non cambia' : seasons(offer.years)}</dd>
          {offer.signingBonus > 0 && (
            <>
              <dt>Premio alla firma</dt>
              <dd>{euro(offer.signingBonus)}</dd>
            </>
          )}
          {offer.bonus > 0 && (
            <>
              <dt>Bonus presenze</dt>
              <dd>{euro(offer.bonus)} l’anno</dd>
            </>
          )}
          {offer.clause > 0 && (
            <>
              <dt>Clausola rescissoria</dt>
              <dd>{euro(offer.clause)}</dd>
            </>
          )}
          {offer.sellOn > 0 && (
            <>
              <dt>Tua quota sulla rivendita</dt>
              <dd>{percent(offer.sellOn)}</dd>
            </>
          )}
          <dt>Ruolo in squadra</dt>
          <dd data-testid="offer-role">
            {offer.squadRole}
            {offer.squadRole !== offer.naturalRole && <span className="muted small"> (ottenuto da te)</span>}
          </dd>
          {offer.kind === 'transfer' && (
            <>
              <dt>Cifra concordata tra i club</dt>
              <dd>{euro(offer.fee)}</dd>
            </>
          )}
          <dt>Per te</dt>
          <dd>
            {parts.length > 0 ? parts.join(' + ') : loan ? 'niente' : 'nessuna commissione (minorenne)'}
          </dd>
        </dl>
        <div className="row small" style={{ flexWrap: 'wrap' }}>
          <span className={`chip ${OPINION_CLASS[opinion]}`}>{p.lastName} è {opinion}</span>
          {reasons.length > 0 && <span className="muted">{reasons.join(', ')}</span>}
        </div>
        {offer.log.length > 0 && (
          <div className="notice stack" style={{ margin: 0, gap: 4, alignItems: 'stretch' }} data-testid="talk-log">
            {offer.log.slice(-4).map((l, i) => (
              <span key={i} className="small">
                <b>{l.who === 'club' ? team.name : 'Tu'}:</b> {l.text}
              </span>
            ))}
          </div>
        )}
        {!loan && offer.patience <= 0 && <span className="chip red" style={{ alignSelf: 'flex-start' }}>Ultima proposta: un’altra richiesta troppo alta e il club si ritira</span>}
        {crowded.length > 0 && (
          <div className="notice warn">Conflitto di interesse: {crowded.map((x) => `${x.firstName} ${x.lastName}`).join(', ')}, tuo assistito, gioca nello stesso ruolo in questo club e non la prenderà bene.</div>
        )}
        {double && (
          <label className="notice warn" style={{ display: 'block' }} data-testid="declare">
            Con un compenso oltre il {percent(FEDERATION.conflict.limit)} dello stipendio lavori anche per il club: è un doppio mandato. Se non lo dichiari, rischi una sanzione della federazione.
            <span className="row small" style={{ marginTop: 6 }}>
              <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} /> Dichiaralo (nessun rischio, ma il giocatore si fiderà un po’ meno)
            </span>
          </label>
        )}
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn-primary" disabled={opinion === 'contrario'} title={opinion === 'contrario' ? 'Il giocatore non vuole firmare a queste condizioni' : ''} onClick={() => void act((g) => signOffer(g, offer.id, declared))} data-testid="sign">
            Accetta e firma
          </button>
          {!loan && (
            <>
              <button disabled={!!tired} title={tired ?? ''} onClick={() => setAsking(true)} data-testid="ask-more">
                Tratta
              </button>
              <button
                disabled={!!pressure}
                title={pressure ?? (real ? 'Hai davvero altre offerte: il club alzerà la sua' : 'Non è vero: se il direttore sportivo lo scopre, se ne ricorderà')}
                onClick={() => void act((g) => mentionRivals(g, offer.id))}
                data-testid="pressure"
              >
                {real ? 'Cita le altre offerte' : 'Bluffa su altri club'}
              </button>
            </>
          )}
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
  const talks = game.agent.talks.filter((t) => game.players[t.playerId]);
  const contested = [...new Set(open.map((o) => o.playerId))].filter((id) => open.filter((o) => o.playerId === id && o.kind !== 'loan').length > 1);
  const closed = game.agent.offers.filter((o) => o.status !== 'pending' && game.players[o.playerId]).slice(-30).reverse();
  return (
    <>
      <PageHead eyebrow="Agenzia" title="Trattative" />
      {contested.map((id) => {
        const obstacle = auctionObstacle(game, id);
        return (
          <div key={id} className="notice" style={{ marginBottom: 12 }}>
            <span>
              Più club vogliono <PlayerLink player={game.players[id]} />: puoi metterli uno contro l’altro, ma qualcuno può ritirarsi.
            </span>
            <span className="spacer" />
            <button disabled={!!obstacle} title={obstacle ?? 'I club rilanciano a turno, una volta sola'} onClick={() => void act((g) => startAuction(g, id))} data-testid="auction">
              Apri un’asta
            </button>
          </div>
        );
      })}
      {talks.length > 0 && (
        <div style={{ marginBottom: 16 }}>
        <Card title="Mandati da trattare">
          <div className="stack" style={{ gap: 10 }} data-testid="mandate-talks">
            {talks.map((t) => (
              <span key={t.playerId} className="row" style={{ flexWrap: 'wrap' }}>
                <PlayerCell game={game} player={game.players[t.playerId]} sub={<span>{t.counter ? 'ha detto a quali condizioni firmerebbe' : 'aspetta la tua proposta'}</span>} />
                <span className="spacer" />
                <span className="muted small">{t.expiresWeek - absoluteWeek(game) <= 1 ? 'ultima settimana' : `ancora ${t.expiresWeek - absoluteWeek(game)} settimane`}</span>
                <ApproachButton player={game.players[t.playerId]} small />
              </span>
            ))}
          </div>
        </Card>
        </div>
      )}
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
