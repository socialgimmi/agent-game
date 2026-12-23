import { useState } from 'react';
import { SPONSORS } from '../../engine/config';
import { clientsOf, mandateOf } from '../../engine/agent/agent';
import { raiseChance, raiseSponsor, refuseSponsor, signSponsor } from '../../engine/agent/sponsors';
import { absoluteWeek } from '../../engine/agent/time';
import type { SponsorOffer } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { act } from '../components/act';
import { TrustBar } from '../components/AgentActions';
import { ImageActions, SocialSelect } from '../components/Image';
import { PlayerCell, PlayerLink } from '../components/Links';
import { Card, PageHead, Stat } from '../components/Page';
import { euro, percent, seasonLabel } from '../format';

function OfferCard({ offer }: { offer: SponsorOffer }) {
  const game = useGame();
  const agreed = mandateOf(game, offer.playerId)?.sponsorShare ?? SPONSORS.share;
  const [share, setShare] = useState(agreed);
  const left = offer.expiresWeek - absoluteWeek(game);
  const penalty = Math.max(0, share - agreed) * 100 * -SPONSORS.trustPerPoint;
  return (
    <Card title={offer.brand}>
      <div className="stack" style={{ gap: 10 }} data-testid="sponsor-offer">
        <PlayerCell game={game} player={game.players[offer.playerId]} sub={<span>sponsor {offer.kind}</span>} />
        <div>
          <b>{euro(offer.yearly)}</b> l’anno per {offer.years} {offer.years === 1 ? 'stagione' : 'stagioni'}
          <div className="muted small">
            Se la condotta scende sotto {SPONSORS.conductClause} il contratto si chiude; con meno di {SPONSORS.minAppearances} presenze la rata dopo è dimezzata.
          </div>
        </div>
        <label className="field">
          La tua quota
          <select value={share} onChange={(e) => setShare(Number(e.target.value))} aria-label="La tua quota" data-testid="sponsor-share">
            {SPONSORS.shares.map((s) => (
              <option key={s} value={s}>
                {percent(s)} · {euro(offer.yearly * s)} l’anno
              </option>
            ))}
          </select>
          {penalty > 0 && <span className="tiny muted">Sopra il {percent(agreed)} il giocatore si fida un po’ meno di te.</span>}
        </label>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn-primary" onClick={() => void act((g) => signSponsor(g, offer.id, share))} data-testid="sponsor-sign">
            Firma
          </button>
          <button
            disabled={offer.asked}
            title={offer.asked ? 'Hai già chiesto di più' : `Riesce circa ${Math.round(raiseChance(game) * 20) * 5} volte su 100. Se dice di no, l’azienda può ritirarsi.`}
            onClick={() => void act((g) => raiseSponsor(g, offer.id))}
            data-testid="sponsor-raise"
          >
            Chiedi il {Math.round((SPONSORS.raise.factor - 1) * 100)}% in più
          </button>
          <button onClick={() => void act((g) => refuseSponsor(g, offer.id))}>Rifiuta</button>
        </div>
        <span className="muted small">{left <= 1 ? 'Decidi entro questa settimana' : `Hai ${left} settimane per decidere`}</span>
      </div>
    </Card>
  );
}

export function SponsorsPage() {
  const game = useGame();
  const { sponsorOffers, sponsors } = game.agent;
  const clients = clientsOf(game).sort((a, b) => mandateOf(game, b.id)!.fame - mandateOf(game, a.id)!.fame);
  return (
    <>
      <PageHead eyebrow="Agenzia" title="Sponsor e immagine" />
      <div className="grid grid-3" style={{ marginBottom: 16 }}>
        <Stat label="Sponsor attivi" value={sponsors.length} />
        <Stat label="Le tue quote in un anno" value={euro(sponsors.reduce((n, s) => n + s.yearly * s.share, 0))} />
        <Stat label="Proposte da valutare" value={sponsorOffers.length} />
      </div>
      {sponsorOffers.length > 0 && (
        <div className="grid grid-3" style={{ marginBottom: 16 }}>
          {sponsorOffers.map((o) => (
            <OfferCard key={o.id} offer={o} />
          ))}
        </div>
      )}
      <Card title="L’immagine dei tuoi assistiti" flush>
        {clients.length === 0 ? (
          <div className="empty">Non rappresenti ancora nessuno.</div>
        ) : (
          <div className="table-wrap">
            <table data-testid="image-table">
              <thead>
                <tr>
                  <th>Giocatore</th>
                  <th>Popolarità</th>
                  <th>Condotta</th>
                  <th>Social</th>
                  <th>Sponsor</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {clients.map((p) => {
                  const m = mandateOf(game, p.id)!;
                  return (
                    <tr key={p.id}>
                      <td>
                        <PlayerCell game={game} player={p} />
                      </td>
                      <td>
                        <TrustBar value={m.fame} title="Popolarità" />
                      </td>
                      <td>
                        <TrustBar value={m.conduct} title={`Condotta: sotto ${SPONSORS.conductClause} gli sponsor se ne vanno`} />
                      </td>
                      <td>
                        <SocialSelect playerId={p.id} value={m.social} />
                      </td>
                      <td className="small">{sponsors.filter((s) => s.playerId === p.id).map((s) => s.brand).join(', ') || <span className="muted">nessuno</span>}</td>
                      <td>
                        <span className="row nowrap">
                          <ImageActions player={p} small />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="muted small">
        La popolarità segue squadra, livello e prestazioni; la condotta dipende da social, interviste e scandali. Gli sponsor pagano ogni stagione e i marchi più grandi chiamano solo procuratori affermati.
      </p>
      {sponsors.length > 0 && (
        <Card title="Contratti in corso" flush>
          <div className="table-wrap">
            <table className="compact" data-testid="sponsor-deals">
              <tbody>
                {sponsors.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <b>{s.brand}</b>
                      <div className="tiny muted">{s.kind}</div>
                    </td>
                    <td>
                      <PlayerLink player={game.players[s.playerId]} />
                    </td>
                    <td className="num">{euro(s.yearly)} l’anno</td>
                    <td className="num">
                      a te <b>{euro(s.yearly * s.share)}</b>
                    </td>
                    <td className="small muted">fino al {seasonLabel(s.expiresSeason)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
