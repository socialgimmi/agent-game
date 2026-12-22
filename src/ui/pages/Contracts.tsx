import { useState } from 'react';
import { CONTRACTS } from '../../engine/config';
import { squadOf } from '../../engine/league/game';
import { currentRenewalAsk, expiringPlayers, offerRenewal, payroll, renewalRefused, renewalTalks } from '../../engine/market/contracts';
import { negotiationMood } from '../../engine/market/negotiation';
import { MoodBadge } from '../components/BidModal';
import { releasePlayer } from '../../engine/market/transfers';
import { ageOf, playerOvr } from '../../engine/ratings';
import { POSITIONS, type Player } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { Ovr, PosBadge } from '../components/Badges';
import { PlayerCell } from '../components/Links';
import { Card, PageHead } from '../components/Page';
import { SortableTable } from '../components/SortableTable';
import { money, seasonLabel } from '../format';

function RenewalRow({ p }: { p: Player }) {
  const game = useGame();
  const { mutate, notify } = useGameStore.getState();
  const ask = currentRenewalAsk(game, p);
  const refused = renewalRefused(game, p);
  const [offer, setOffer] = useState(Math.round((ask * 0.9) / 10_000) * 10);
  const [years, setYears] = useState(2);
  const season = game.meta.season;

  const propose = async () => {
    const res = await mutate((g) => offerRenewal(g, p.id, offer * 1000, years));
    if (res.ok) notify(`${p.firstName} ${p.lastName} ha firmato: ${money(res.salary)} l'anno fino al ${seasonLabel(res.expiresSeason)}.`);
    else if (res.reason === 'tooLow') notify(`${p.lastName} non accetta, ma scende a ${money(res.ask)} l'anno.`, 'err');
    else if (res.reason === 'refused') notify(res.message ?? `${p.lastName} ha interrotto la trattativa.`, 'err');
    else if (res.reason === 'wageBudget') notify('Offerta oltre il monte ingaggi consentito.', 'err');
    else notify('Offerta non valida.', 'err');
  };
  const letGo = async () => {
    if (!confirm(`Lasciare andare subito ${p.firstName} ${p.lastName}?`)) return;
    const res = await mutate((g) => releasePlayer(g, p.id));
    notify(res.ok ? `${p.lastName} lascia la squadra.` : res.reason, res.ok ? 'ok' : 'err');
  };

  return (
    <tr>
      <td>
        <PlayerCell game={game} player={p} sub={<span>{ageOf(p, season)} anni</span>} />
      </td>
      <td>
        <PosBadge pos={p.position} />
      </td>
      <td className="num">
        <Ovr value={playerOvr(p)} />
      </td>
      <td className="num">{money(p.contract.salary)}</td>
      <td className="num">
        <b>{money(ask)}</b>
        {renewalTalks(game, p) && (
          <div style={{ marginTop: 4 }}>
            <MoodBadge mood={negotiationMood(renewalTalks(game, p))} />
          </div>
        )}
      </td>
      <td>
        {refused ? (
          <span className="badge injury">Trattativa interrotta</span>
        ) : (
          <span className="row">
            <input
              type="number"
              step={10}
              style={{ width: 100 }}
              value={offer}
              onChange={(e) => setOffer(Number(e.target.value))}
              aria-label="Offerta in migliaia"
            />
            <span className="muted small">k€</span>
            <select value={years} onChange={(e) => setYears(Number(e.target.value))} aria-label="Anni">
              {Array.from({ length: CONTRACTS.maxYears }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {i + 1} {i ? 'anni' : 'anno'}
                </option>
              ))}
            </select>
          </span>
        )}
      </td>
      <td className="actions">
        <div>
          <button className="btn-sm btn-primary" disabled={refused} onClick={() => void propose()}>
            Proponi
          </button>
          <button className="btn-sm btn-danger" onClick={() => void letGo()}>
            Lascia andare
          </button>
        </div>
      </td>
    </tr>
  );
}

export function ContractsPage() {
  const game = useGame();
  const userId = game.meta.userTeamId;
  const team = game.teams[userId];
  const expiring = expiringPlayers(game, userId);
  const offseason = game.meta.phase === 'offseason';
  const season = game.meta.season;

  return (
    <>
      <PageHead eyebrow="Mercato" title="Contratti">
        <span className="chip">
          Monte ingaggi {money(payroll(game, userId))} / {money(team.finances.wageBudget)}
        </span>
      </PageHead>
      <Card title={`Rinnovi (${expiring.length})`} flush>
        <p className="muted small" style={{ padding: '0 18px' }}>
          {offseason
            ? 'Questi contratti sono scaduti: rinnova chi vuoi tenere prima di iniziare la stagione, gli altri lasceranno la squadra.'
            : 'Contratti in scadenza a fine stagione: puoi rinnovarli ora o in estate. Chi non rinnovi se ne andrà a parametro zero.'}{' '}
          I giocatori hanno un margine: puoi offrire meno della richiesta e la abbasseranno un po' alla volta, ma dopo troppe offerte basse interrompono la
          trattativa. Contratti più lunghi piacciono ai giocatori più anziani.
        </p>
        {expiring.length === 0 ? (
          <div className="empty">Nessun contratto da rinnovare.</div>
        ) : (
          <div className="table-wrap">
            <table data-testid="renewals">
              <thead>
                <tr>
                  <th>Giocatore</th>
                  <th>Ruolo</th>
                  <th className="num">OVR</th>
                  <th className="num">Attuale</th>
                  <th className="num">Richiesta</th>
                  <th>Offerta</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {expiring.map((p) => (
                  <RenewalRow key={p.id} p={p} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <div style={{ marginTop: 16 }}>
        <Card title="Tutti i contratti" flush>
          <SortableTable
            rows={squadOf(game, userId).filter((p) => !p.loan)}
            rowKey={(p) => p.id}
            defaultSort={{ key: 'exp', desc: false }}
            columns={[
              {
                key: 'name',
                label: 'Giocatore',
                sort: (p) => p.lastName,
                render: (p) => <PlayerCell game={game} player={p} size={28} />,
              },
              {
                key: 'role',
                label: 'Ruolo',
                sort: (p) => POSITIONS.indexOf(p.position),
                render: (p) => <PosBadge pos={p.position} />,
              },
              {
                key: 'age',
                label: 'Età',
                numeric: true,
                sort: (p) => ageOf(p, season),
                render: (p) => ageOf(p, season),
              },
              {
                key: 'ovr',
                label: 'OVR',
                numeric: true,
                sort: playerOvr,
                render: (p) => <Ovr value={playerOvr(p)} />,
              },
              {
                key: 'salary',
                label: 'Stipendio',
                numeric: true,
                sort: (p) => p.contract.salary,
                render: (p) => money(p.contract.salary),
              },
              {
                key: 'exp',
                label: 'Scadenza',
                numeric: true,
                sort: (p) => p.contract.expiresSeason,
                render: (p) => seasonLabel(p.contract.expiresSeason),
              },
              {
                key: 'value',
                label: 'Valore',
                numeric: true,
                sort: (p) => p.value,
                render: (p) => money(p.value),
              },
            ]}
          />
        </Card>
      </div>
    </>
  );
}
