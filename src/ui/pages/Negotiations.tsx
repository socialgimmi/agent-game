import { Check, Handshake, X } from 'lucide-react';
import { useState } from 'react';
import { acceptIncoming, acceptProposal, counterIncoming, openOffers, rejectIncoming, withdrawOffer } from '../../engine/market/negotiation';
import { quickSale, loanOut } from '../../engine/market/negotiation';
import { squadOf } from '../../engine/league/game';
import { windowStatus } from '../../engine/market/window';
import { playerOvr } from '../../engine/ratings';
import type { TransferOffer } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { BidModal } from '../components/BidModal';
import { Ovr, PosBadge } from '../components/Badges';
import { PlayerCell, TeamLink } from '../components/Links';
import { Card, PageHead } from '../components/Page';
import { money } from '../format';

const STATUS: Record<TransferOffer['status'], string> = {
  pending: 'In attesa',
  countered: 'Controfferta',
  accepted: 'Conclusa',
  rejected: 'Rifiutata',
  expired: 'Scaduta',
  withdrawn: 'Ritirata',
};

function CounterBox({ offer }: { offer: TransferOffer }) {
  const { mutate, notify } = useGameStore.getState();
  const [value, setValue] = useState(Math.round((offer.fee * 1.2) / 1000));
  return (
    <span className="row">
      <input type="number" step={50} style={{ width: 110 }} value={value} onChange={(e) => setValue(Number(e.target.value))} aria-label="Controproposta in migliaia" />
      <span className="muted small">k€</span>
      <button
        className="btn-sm"
        onClick={async () => {
          const r = await mutate((g) => counterIncoming(g, offer.id, value * 1000));
          notify(r.message, r.result === 'withdrawn' ? 'err' : 'ok');
        }}
      >
        Chiedi di più
      </button>
    </span>
  );
}

export function NegotiationsPage() {
  const game = useGame();
  const { mutate, notify } = useGameStore.getState();
  const [rebid, setRebid] = useState<number | null>(null);
  const userId = game.meta.userTeamId;
  const window = windowStatus(game);
  const open = openOffers(game);
  const incoming = open.filter((o) => o.sellerId === userId && !o.proposal);
  const proposals = open.filter((o) => o.buyerId === userId && o.proposal);
  const mine = open.filter((o) => o.buyerId === userId && !o.proposal);
  const history = game.offers.filter((o) => (o.buyerId === userId || o.sellerId === userId) && o.status !== 'pending' && o.status !== 'countered').slice(-25).reverse();
  const listed = squadOf(game, userId).filter((p) => p.transferListed && !p.loan);

  const player = (o: TransferOffer) => game.players[o.playerId];

  return (
    <>
      <PageHead eyebrow="Mercato" title="Trattative">
        <span className={`chip ${window.open ? 'green' : 'dim'}`}>
          {window.open ? `Finestra ${window.name} aperta` : 'Finestra chiusa'} · {window.info}
        </span>
      </PageHead>
      <div className="stack">
        <Card title={`Offerte per i tuoi giocatori (${incoming.length})`} flush>
          {incoming.length === 0 && <div className="empty">Nessuna offerta. Metti in vendita qualche giocatore dalla Rosa per attirare interesse.</div>}
          {incoming.map((o) => {
            const p = player(o);
            const fee = o.status === 'countered' ? (o.counterFee ?? o.fee) : o.fee;
            return (
              <div className="inbox-item" key={o.id} data-testid="incoming-offer">
                <PlayerCell game={game} player={p} size={44} sub={<PosBadge pos={p.position} />} />
                <Ovr value={playerOvr(p)} />
                <div className="ii-main">
                  <span className="row">
                    <TeamLink team={game.teams[o.buyerId]} size={20} /> {o.kind === 'loan' ? 'lo vuole in prestito' : 'offre'}
                  </span>
                  <span className="muted small">Valore di mercato {money(p.value)}{o.note ? ` · ${o.note}` : ''}</span>
                </div>
                <span className="ii-fee">{money(fee)}</span>
                <div className="row">
                  <button className="btn-primary btn-sm" onClick={async () => notify((await mutate((g) => acceptIncoming(g, o.id))).message)}>
                    <Check size={14} /> Accetta
                  </button>
                  {o.status === 'pending' && o.kind === 'transfer' && <CounterBox offer={o} />}
                  <button className="btn-sm btn-danger" onClick={() => void mutate((g) => rejectIncoming(g, o.id))}>
                    <X size={14} /> Rifiuta
                  </button>
                </div>
              </div>
            );
          })}
        </Card>

        <Card title={`Giocatori proposti dalle altre squadre (${proposals.length})`} flush>
          {proposals.length === 0 && <div className="empty">Nessuna proposta al momento.</div>}
          {proposals.map((o) => {
            const p = player(o);
            return (
              <div className="inbox-item" key={o.id} data-testid="proposal">
                <PlayerCell game={game} player={p} size={44} sub={<PosBadge pos={p.position} />} />
                <Ovr value={playerOvr(p)} />
                <div className="ii-main">
                  <span className="row">
                    <TeamLink team={game.teams[o.sellerId]} size={20} /> te lo propone
                  </span>
                  <span className="muted small">Stipendio richiesto {money(o.salary)} / anno</span>
                </div>
                <span className="ii-fee">{money(o.fee)}</span>
                <div className="row">
                  <button
                    className="btn-primary btn-sm"
                    onClick={async () => {
                      const r = await mutate((g) => acceptProposal(g, o.id));
                      notify(r.result === 'done' ? `${p.lastName} è tuo!` : r.result === 'rejected' ? r.reason : 'Il giocatore chiede di più: fai un’offerta dalla sua pagina.', r.result === 'done' ? 'ok' : 'err');
                    }}
                  >
                    <Check size={14} /> Acquista
                  </button>
                  <button className="btn-sm btn-danger" onClick={() => void mutate((g) => rejectIncoming(g, o.id))}>
                    <X size={14} /> No grazie
                  </button>
                </div>
              </div>
            );
          })}
        </Card>

        <Card title={`Le tue trattative in corso (${mine.length})`} flush>
          {mine.length === 0 && <div className="empty">Nessuna trattativa aperta. Cerca giocatori dal Mercato.</div>}
          {mine.map((o) => {
            const p = player(o);
            return (
              <div className="inbox-item" key={o.id}>
                <PlayerCell game={game} player={p} size={44} sub={<PosBadge pos={p.position} />} />
                <div className="ii-main">
                  <span className="row">
                    <TeamLink team={game.teams[o.sellerId]} size={20} /> {o.note ?? 'risponde'}
                  </span>
                  <span className="muted small">Tua offerta {money(o.fee)}</span>
                </div>
                <span className="ii-fee">{money(o.counterFee ?? o.fee)}</span>
                <div className="row">
                  <button className="btn-primary btn-sm" onClick={() => setRebid(p.id)}>
                    <Handshake size={14} /> Riprendi
                  </button>
                  <button className="btn-sm" onClick={() => void mutate((g) => withdrawOffer(g, o.id))}>
                    Ritira
                  </button>
                </div>
              </div>
            );
          })}
        </Card>

        {listed.length > 0 && (
          <Card title="I tuoi giocatori in vendita" flush>
            {listed.map((p) => (
              <div className="inbox-item" key={p.id}>
                <PlayerCell game={game} player={p} size={40} sub={<PosBadge pos={p.position} />} />
                <Ovr value={playerOvr(p)} />
                <span className="ii-main muted small">Valore {money(p.value)}</span>
                <div className="row">
                  <button className="btn-sm" disabled={!window.open} onClick={async () => { const r = await mutate((g) => quickSale(g, p.id)); notify(r.message, r.ok ? 'ok' : 'err'); }} title="Cessione immediata all'85% del valore">
                    Vendi subito
                  </button>
                  <button className="btn-sm" disabled={!window.open} onClick={async () => { const r = await mutate((g) => loanOut(g, p.id)); notify(r.message, r.ok ? 'ok' : 'err'); }}>
                    Presta
                  </button>
                </div>
              </div>
            ))}
          </Card>
        )}

        <Card title="Storico" flush>
          {history.length === 0 && <div className="empty">Ancora nessuna trattativa conclusa.</div>}
          {history.length > 0 && (
            <div className="table-wrap">
              <table className="compact">
                <thead>
                  <tr>
                    <th>Giocatore</th>
                    <th>Da</th>
                    <th>A</th>
                    <th className="num">Cifra</th>
                    <th>Esito</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((o) => {
                    const p = player(o);
                    return (
                      <tr key={o.id}>
                        <td>{p ? <PlayerCell game={game} player={p} size={26} /> : '?'}</td>
                        <td>
                          <TeamLink team={game.teams[o.sellerId]} short size={16} />
                        </td>
                        <td>
                          <TeamLink team={game.teams[o.buyerId]} short size={16} />
                        </td>
                        <td className="num">{money(o.fee)}</td>
                        <td>
                          <span className={`badge ${o.status === 'accepted' ? 'green' : ''}`}>{o.kind === 'loan' ? 'Prestito · ' : ''}{STATUS[o.status]}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
      {rebid !== null && <BidModal player={game.players[rebid]} onClose={() => setRebid(null)} />}
    </>
  );
}
