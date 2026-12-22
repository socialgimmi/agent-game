import type { GameState } from '../../engine/types';
import { Banknote, Building2, Dumbbell, GraduationCap, Handshake, Landmark, ShoppingBag, Ticket } from 'lucide-react';
import { useState } from 'react';
import { FINANCE, REVENUE } from '../../engine/config';
import { EURO_BY_ID, STAGE_LABEL, teamEuroComp } from '../../engine/europe/europe';
import {
  attendance,
  chooseSponsor,
  clubPayroll,
  expandStadium,
  expansionCost,
  homeGamesPerSeason,
  ledgerExpenses,
  ledgerIncome,
  loanCapacity,
  loanInstalment,
  loanRate,
  merchIncome,
  merchUpgradeCost,
  projectedCosts,
  projectedRevenue,
  referenceSeasonTicketPrice,
  referenceTicketPrice,
  repayLoan,
  seasonTicketDemand,
  setSeasonTicketPrice,
  setTicketPrice,
  takeLoan,
  ticketDemand,
  trainingUpgradeCost,
  operatingIncome,
  setWageShare,
  transferBudget,
  tvBreakdown,
  tvMoney,
  upgradeMerch,
  upgradeTraining,
  upgradeYouth,
  youthUpgradeCost,
  type InvestResult,
} from '../../engine/finance/finance';
import { teamEcon } from '../../engine/leagues/economy';
import type { Ledger } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { LevelDots } from '../components/Badges';
import { teamCoach } from '../../engine/coach/coach';
import { BarList } from '../components/Charts';
import { Card, PageHead, Stat, Tabs } from '../components/Page';
import { money, seasonLabel, signedMoney } from '../format';
import { competitionName, userCompetitionId } from '../leagues';

function LedgerView({ ledger }: { ledger: Ledger }) {
  const income = [
    { label: 'Biglietti', value: ledger.tickets },
    { label: 'Abbonamenti', value: ledger.seasonTickets },
    { label: 'TV', value: ledger.tv },
    { label: 'Sponsor', value: ledger.sponsor },
    { label: 'Merchandising', value: ledger.merch },
    { label: 'Premi campionato', value: ledger.prizes },
    { label: 'Premi UEFA', value: ledger.uefa ?? 0 },
    { label: 'Coppa nazionale', value: ledger.cup ?? 0 },
    { label: 'Cessioni', value: ledger.transfersIn },
    { label: 'Indennizzi allenatori', value: ledger.staffIn ?? 0 },
  ].filter((r) => r.value > 0 || r.label !== 'Indennizzi allenatori');
  const expenses = [
    { label: 'Stipendi', value: ledger.wages },
    { label: 'Staff tecnico', value: ledger.staff ?? 0 },
    { label: 'Acquisti', value: ledger.transfersOut },
    { label: 'Investimenti', value: ledger.investments },
    { label: 'Stadio', value: ledger.maintenance },
    { label: 'Vivaio', value: ledger.youth },
    { label: 'Centro sportivo', value: ledger.training },
    { label: 'Interessi', value: ledger.interest },
    { label: 'Multe fair play', value: ledger.fines ?? 0 },
  ].filter((r) => r.value > 0 || r.label !== 'Multe fair play');
  const max = Math.max(1, ...income.map((r) => r.value), ...expenses.map((r) => r.value));
  const net = ledgerIncome(ledger) - ledgerExpenses(ledger);
  return (
    <div className="grid grid-2">
      <div>
        <h3 style={{ marginBottom: 10 }}>Entrate · {money(ledgerIncome(ledger))}</h3>
        <BarList rows={income} max={max} kind="in" format={money} />
      </div>
      <div>
        <h3 style={{ marginBottom: 10 }}>Uscite · {money(ledgerExpenses(ledger))}</h3>
        <BarList rows={expenses} max={max} kind="out" format={money} />
      </div>
      <div className="span-2 row">
        <span className="muted">Risultato della gestione</span>
        <b className={net >= 0 ? 't-top' : 't-bad'} style={{ fontFamily: 'var(--display)', fontSize: 24 }}>
          {signedMoney(net)}
        </b>
        {(ledger.loanIn > 0 || ledger.loanRepaid > 0) && (
          <span className="muted small">
            · prestiti ricevuti {money(ledger.loanIn)}, rimborsati {money(ledger.loanRepaid)}
          </span>
        )}
        {ledger.homeGames > 0 && <span className="muted small">· media spettatori {Math.round(ledger.attendance / ledger.homeGames).toLocaleString('it-IT')}</span>}
      </div>
    </div>
  );
}

export function FinancesPage() {
  const game = useGame();
  const { mutate, notify } = useGameStore.getState();
  const userId = game.meta.userTeamId;
  const team = game.teams[userId];
  const f = team.finances;
  const econ = teamEcon(team);
  const offseason = game.meta.phase === 'offseason';
  const [view, setView] = useState<'current' | 'last'>('current');
  const [price, setPrice] = useState(f.ticketPrice);
  const [stPrice, setStPrice] = useState(f.seasonTicketPrice);
  const [loanAmount, setLoanAmount] = useState(Math.round(loanCapacity(team) / 2 / 100_000) / 10);
  const ref = referenceTicketPrice(team.reputation, econ);
  const stRef = referenceSeasonTicketPrice(team);
  const payroll = clubPayroll(game, userId);
  const crowd = attendance(team);
  const demand = Math.round(ticketDemand(team));
  const games = homeGamesPerSeason(team);
  const balance = projectedRevenue(team) - payroll - projectedCosts(team) - loanInstalment(team);
  const tv = tvBreakdown(game, team);
  const euroComp = teamEuroComp(game, userId);
  const lastRec = team.record?.at(-1);
  const [share, setShare] = useState(f.wageShare ?? FINANCE.wageBudgetShare);
  const wageRatio = payroll / Math.max(1, projectedRevenue(team));
  const years = [...(f.years ?? [])].reverse();

  const run = async (fn: (g: GameState) => InvestResult, what: string) => {
    const r = await mutate((g) => fn(g));
    notify(r.ok ? `${what}${r.cost ? `: ${money(r.cost)}` : ''}.` : r.reason, r.ok ? 'ok' : 'err');
  };

  return (
    <>
      <PageHead eyebrow={`${team.name} · ${competitionName(userCompetitionId(game))}`} title="Finanze e stadio" />
      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <Card>
          <Stat label="Cassa" value={money(f.cash)} delta={f.bankLoan ? `Debito bancario ${money(f.bankLoan.remaining)}` : 'Nessun debito bancario'} />
        </Card>
        <Card>
          <Stat label="Ricavi previsti" value={money(projectedRevenue(team))} delta="Per stagione, con le impostazioni attuali" />
        </Card>
        <Card>
          <Stat label="Monte ingaggi" value={money(payroll)} delta={`Tetto fissato dalla società: ${money(f.wageBudget)}`} />
        </Card>
        <Card>
          <Stat label="Saldo previsto" value={<span className={balance >= 0 ? 't-top' : 't-bad'}>{signedMoney(balance)}</span>} delta="Senza mercato e premi" />
        </Card>
      </div>
      {payroll > f.wageBudget && <div className="notice warn">Il monte ingaggi supera il tetto della società: non potrai aumentare gli stipendi finché non rientri.</div>}
      {f.parachute > 0 && <div className="notice">Paracadute per la retrocessione: {money(f.parachute)} di diritti TV in più in questa stagione.</div>}

      <div className="grid grid-3" style={{ marginBottom: 16 }}>
        <Card title={<span className="row"><Building2 size={18} /> Stadio</span>}>
          <dl className="kv">
            <dt>Capienza</dt>
            <dd>{f.stadiumCapacity.toLocaleString('it-IT')} posti</dd>
            <dt>Richiesta per partita</dt>
            <dd>{demand.toLocaleString('it-IT')}</dd>
            <dt>Spettatori previsti</dt>
            <dd>
              {crowd.toLocaleString('it-IT')} ({Math.round((100 * crowd) / f.stadiumCapacity)}%)
            </dd>
            <dt>Manutenzione</dt>
            <dd>{money(f.stadiumCapacity * FINANCE.maintenancePerSeat * econ)} / anno</dd>
          </dl>
          <div style={{ marginTop: 12 }}>
            {f.stadiumExpansion ? (
              <span className="badge green">
                +{f.stadiumExpansion.seats.toLocaleString('it-IT')} posti pronti nel {seasonLabel(f.stadiumExpansion.readySeason)}
              </span>
            ) : (
              <button className="btn-primary" disabled={f.cash < expansionCost(team)} onClick={() => void run((g) => expandStadium(g, userId), 'Ampliamento avviato')} data-testid="expand-stadium">
                Amplia di {FINANCE.expansionSeats.toLocaleString('it-IT')} posti ({money(expansionCost(team))})
              </button>
            )}
            <p className="muted small">{demand > f.stadiumCapacity ? 'Lo stadio è pieno: ampliarlo porta subito più incassi.' : 'Ci sono ancora posti liberi.'}</p>
          </div>
        </Card>

        <Card title={<span className="row"><Ticket size={18} /> Biglietti e abbonamenti</span>}>
          <div className="stack" style={{ gap: 10 }}>
            <label className="field">
              Biglietto singolo: €{price} (riferimento €{ref})
              <input type="range" min={FINANCE.minTicketPrice} max={Math.max(ref * 3, 20)} value={price} onChange={(e) => setPrice(Number(e.target.value))} onMouseUp={() => void mutate((g) => setTicketPrice(g, userId, price))} onTouchEnd={() => void mutate((g) => setTicketPrice(g, userId, price))} onKeyUp={() => void mutate((g) => setTicketPrice(g, userId, price))} aria-label="Prezzo del biglietto" />
            </label>
            <label className="field">
              Abbonamento: €{stPrice} (riferimento €{stRef}) {offseason ? '' : '· modificabile in estate'}
              <input type="range" min={Math.round(stRef * 0.3)} max={Math.round(stRef * 2.5)} value={stPrice} disabled={!offseason} onChange={(e) => setStPrice(Number(e.target.value))} onMouseUp={() => void mutate((g) => setSeasonTicketPrice(g, userId, stPrice))} onTouchEnd={() => void mutate((g) => setSeasonTicketPrice(g, userId, stPrice))} onKeyUp={() => void mutate((g) => setSeasonTicketPrice(g, userId, stPrice))} aria-label="Prezzo dell'abbonamento" data-testid="season-ticket" />
            </label>
            <dl className="kv">
              <dt>{offseason ? 'Abbonati previsti' : 'Abbonati'}</dt>
              <dd>{(offseason ? seasonTicketDemand(team) : f.seasonTicketHolders).toLocaleString('it-IT')}</dd>
              <dt>Incasso abbonamenti</dt>
              <dd>{money((offseason ? seasonTicketDemand(team) : f.seasonTicketHolders) * f.seasonTicketPrice)}</dd>
              <dt>Incasso a partita (biglietti)</dt>
              <dd>{money(Math.max(0, crowd - f.seasonTicketHolders) * f.ticketPrice)}</dd>
              <dt>Partite in casa</dt>
              <dd>{games}</dd>
            </dl>
            <span className="muted small">Gli abbonamenti si incassano subito a inizio stagione; un prezzo basso riempie lo stadio ma rende meno per partita.</span>
          </div>
        </Card>

        <Card title={<span className="row"><Handshake size={18} /> Sponsor di maglia</span>}>
          {f.sponsor ? (
            <dl className="kv">
              <dt>Sponsor</dt>
              <dd>{f.sponsor.name}</dd>
              <dt>Garantito</dt>
              <dd>{money(f.sponsor.perSeason)} / anno</dd>
              {f.sponsor.bonus > 0 && (
                <>
                  <dt>Bonus</dt>
                  <dd>
                    {money(f.sponsor.bonus)} se arrivi entro il {f.sponsor.bonusPosition}° posto
                  </dd>
                </>
              )}
              <dt>Scadenza</dt>
              <dd>{seasonLabel(f.sponsor.untilSeason)}</dd>
            </dl>
          ) : f.sponsorOffers.length ? (
            <div className="stack" style={{ gap: 8 }} data-testid="sponsor-offers">
              <span className="muted small">Scegli lo sponsor per la nuova stagione (altrimenti verrà firmata la prima offerta):</span>
              {f.sponsorOffers.map((o, i) => (
                <div key={o.name} className="row" style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '8px 10px' }}>
                  <div className="stack" style={{ gap: 2, flex: 1 }}>
                    <b>{o.name}</b>
                    <span className="muted small">
                      {money(o.perSeason)}/anno{o.bonus ? ` + ${money(o.bonus)} se entro il ${o.bonusPosition}°` : ''} · fino al {seasonLabel(o.untilSeason)}
                    </span>
                  </div>
                  <button className="btn-sm btn-primary" onClick={() => void run((g) => chooseSponsor(g, userId, i), `Firmato con ${o.name}`)}>
                    Firma
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted small">Nessuno sponsor: le offerte arrivano durante la pausa estiva.</p>
          )}
          <p className="muted small">Gli sponsor pagano di più ai club impegnati nelle coppe europee.</p>
        </Card>

        <Card title={<span className="row"><Landmark size={18} /> Prestiti bancari</span>}>
          <div className="stack" style={{ gap: 10 }}>
            <dl className="kv">
              <dt>La banca concede fino a</dt>
              <dd>{money(loanCapacity(team))}</dd>
              <dt>Tasso annuo</dt>
              <dd>{Math.round(loanRate(team) * 1000) / 10}%</dd>
              {f.bankLoan && (
                <>
                  <dt>Debito residuo</dt>
                  <dd>{money(f.bankLoan.remaining)}</dd>
                  <dt>Rata stagionale</dt>
                  <dd>{money(loanInstalment(team))}</dd>
                </>
              )}
            </dl>
            <span className="row">
              <input type="number" step={0.5} min={0} style={{ width: 100 }} value={loanAmount} onChange={(e) => setLoanAmount(Number(e.target.value))} aria-label="Importo in milioni" />
              <span className="muted small">mln</span>
              <button className="btn-sm btn-primary" onClick={() => void run((g) => takeLoan(g, userId, loanAmount * 1_000_000), 'Prestito ottenuto')} data-testid="take-loan">
                Chiedi prestito
              </button>
              {f.bankLoan && (
                <button className="btn-sm" onClick={() => void run((g) => repayLoan(g, userId), 'Prestito estinto')}>
                  Estingui
                </button>
              )}
            </span>
            <span className="muted small">Si rimborsa in {FINANCE.loanSeasons} stagioni, giornata per giornata, con gli interessi. La rata riduce il tetto ingaggi.</span>
          </div>
        </Card>

        <Card title={<span className="row"><ShoppingBag size={18} /> Merchandising</span>}>
          <div className="stack" style={{ gap: 10 }}>
            <span className="row">
              <LevelDots level={f.merchLevel} /> <span className="muted small">Livello {f.merchLevel}</span>
            </span>
            <dl className="kv">
              <dt>Ricavi previsti</dt>
              <dd>{money(merchIncome(team))} / anno</dd>
              <dt>Tifosi</dt>
              <dd>{f.fans.toLocaleString('it-IT')}</dd>
            </dl>
            {f.merchLevel < 5 && (
              <button className="btn-primary" disabled={f.cash < merchUpgradeCost(team)} onClick={() => void run((g) => upgradeMerch(g, userId), 'Negozi potenziati')} data-testid="upgrade-merch">
                Nuovi negozi e store online ({money(merchUpgradeCost(team))})
              </button>
            )}
          </div>
        </Card>

        <Card title={<span className="row"><Dumbbell size={18} /> Centro sportivo</span>}>
          <div className="stack" style={{ gap: 10 }}>
            <span className="row">
              <LevelDots level={f.trainingLevel} /> <span className="muted small">Livello {f.trainingLevel}</span>
            </span>
            <span className="muted small">
              Recupero più rapido tra le partite (+{Math.round(FINANCE.trainingRecoveryBonus * (f.trainingLevel - 1) * 10) / 10} punti di condizione a giornata) e {Math.round(FINANCE.trainingInjuryReduction * (f.trainingLevel - 1) * 100)}% di infortuni in meno. Costo {money(FINANCE.trainingCost[f.trainingLevel] * econ)} / anno.
            </span>
            {f.trainingLevel < 5 && (
              <button className="btn-primary" disabled={f.cash < trainingUpgradeCost(team)} onClick={() => void run((g) => upgradeTraining(g, userId), 'Centro sportivo potenziato')}>
                Potenzia ({money(trainingUpgradeCost(team))})
              </button>
            )}
          </div>
        </Card>

        <Card title={<span className="row"><GraduationCap size={18} /> Centro giovanile</span>}>
          <div className="stack" style={{ gap: 10 }}>
            <span className="row">
              <LevelDots level={f.youthLevel} /> <span className="muted small">Livello {f.youthLevel}</span>
            </span>
            <span className="muted small">Costo {money(FINANCE.youthCost[f.youthLevel] * econ)} / anno. Migliora crescita e qualità dei giovani.</span>
            {f.youthLevel < 5 && (
              <button className="btn-primary" disabled={f.cash < youthUpgradeCost(team)} onClick={() => void run((g) => upgradeYouth(g, userId), 'Centro giovanile potenziato')}>
                Potenzia ({money(youthUpgradeCost(team))})
              </button>
            )}
          </div>
        </Card>

        <Card title={<span className="row"><Landmark size={18} /> Diritti TV e premi</span>}>
          <dl className="kv">
            <dt>Diritti TV della stagione</dt>
            <dd>{money(tvMoney(team))}</dd>
            <dt>Quota uguale per tutti</dt>
            <dd>{money(tv.equal)}</dd>
            <dt>Merito ({tv.meritPosition}° posto la scorsa stagione)</dt>
            <dd>{money(tv.merit)}</dd>
            <dt>Bacino d'utenza e storia</dt>
            <dd>{money(tv.audience)}</dd>
            <dt>Coppa europea</dt>
            <dd>{euroComp ? `${EURO_BY_ID[euroComp].name} (attesi ${money(f.euroExpected ?? 0)})` : 'Non qualificata'}</dd>
            {lastRec?.euro && (
              <>
                <dt>Europa la scorsa stagione</dt>
                <dd>
                  {EURO_BY_ID[lastRec.euro.compId]?.short}: {STAGE_LABEL[lastRec.euro.stage]}
                </dd>
              </>
            )}
          </dl>
          <span className="muted small">
            Il campionato divide i diritti TV: {Math.round(REVENUE.tvEqual * 100)}% in parti uguali, {Math.round(REVENUE.tvMerit * 100)}% per i risultati della stagione precedente, il resto per bacino e storia. I premi UEFA arrivano partita per partita e turno per turno.
          </span>
        </Card>

        <Card title={<span className="row"><Banknote size={18} /> Budget e fair play finanziario</span>}>
          <div className="stack" style={{ gap: 10 }}>
            <label className="field">
              Quota dei ricavi per gli stipendi: {Math.round(share * 100)}%
              <input
                type="range"
                min={REVENUE.wageShareMin * 100}
                max={REVENUE.wageShareMax * 100}
                value={Math.round(share * 100)}
                onChange={(e) => setShare(Number(e.target.value) / 100)}
                onMouseUp={() => void mutate((g) => setWageShare(g, userId, share))}
                onTouchEnd={() => void mutate((g) => setWageShare(g, userId, share))}
                onKeyUp={() => void mutate((g) => setWageShare(g, userId, share))}
                aria-label="Quota dei ricavi destinata agli stipendi"
                data-testid="wage-share"
              />
            </label>
            <dl className="kv">
              <dt>Tetto ingaggi</dt>
              <dd>{money(f.wageBudget)}</dd>
              <dt>Budget trasferimenti</dt>
              <dd>{money(transferBudget(team))}</dd>
              <dt>Stipendi / ricavi previsti</dt>
              <dd className={wageRatio > REVENUE.ffpFineRatio ? 't-bad' : wageRatio > REVENUE.ffpWarnRatio ? 't-low' : 't-top'}>{Math.round(wageRatio * 100)}%</dd>
            </dl>
            <span className="muted small">
              Più quota agli stipendi significa una rosa più forte ma meno margine. Fair play finanziario: i club che giocano in Europa con stipendi oltre il {Math.round(REVENUE.ffpFineRatio * 100)}% dei ricavi pagano una multa a fine stagione (avviso oltre il {Math.round(REVENUE.ffpWarnRatio * 100)}%).
            </span>
          </div>
        </Card>

        <Card title="Costi fissi" className="span-2">
          <dl className="kv">
            <dt>Stipendi</dt>
            <dd>{money(payroll)} / anno</dd>
            <dt>Allenatore</dt>
            <dd>{money(teamCoach(game, team.id)?.contract.salary ?? 0)} / anno</dd>
            <dt>Stadio, vivaio, centro sportivo</dt>
            <dd>{money(projectedCosts(team))} / anno</dd>
            <dt>Rata del prestito</dt>
            <dd>{money(loanInstalment(team))} / anno</dd>
            <dt>Economia del campionato</dt>
            <dd>×{econ.toFixed(2)} rispetto alla Serie A</dd>
          </dl>
        </Card>
      </div>

      <Card
        title="Bilancio"
        action={
          f.lastLedger ? (
            <Tabs
              value={view}
              onChange={setView}
              options={[
                { id: 'current', label: 'Stagione in corso' },
                { id: 'last', label: 'Stagione scorsa' },
              ]}
            />
          ) : undefined
        }
      >
        <LedgerView ledger={view === 'last' && f.lastLedger ? f.lastLedger : f.ledger} />
        <p className="muted small" style={{ marginTop: 8 }}>
          Ricavi operativi della stagione (senza cessioni): {money(operatingIncome(view === 'last' && f.lastLedger ? f.lastLedger : f.ledger))}
        </p>
      </Card>

      {years.length > 0 && (
        <Card title="Storico dei bilanci" flush>
          <div className="table-wrap">
            <table data-testid="finance-history">
              <thead>
                <tr>
                  <th>Stagione</th>
                  <th className="num">Ricavi</th>
                  <th className="num">Costi</th>
                  <th className="num">Risultato</th>
                  <th className="num">Stipendi</th>
                  <th className="num">Stip./ricavi</th>
                  <th className="num">Mercato (saldo)</th>
                  <th className="num">Cassa finale</th>
                  <th>Fair play</th>
                </tr>
              </thead>
              <tbody>
                {years.map((y) => (
                  <tr key={y.season}>
                    <td>{seasonLabel(y.season)}</td>
                    <td className="num">{money(y.revenue)}</td>
                    <td className="num">{money(y.expenses)}</td>
                    <td className={`num ${y.revenue - y.expenses >= 0 ? 't-top' : 't-bad'}`}>{signedMoney(y.revenue - y.expenses)}</td>
                    <td className="num">{money(y.wages)}</td>
                    <td className="num">{Math.round(y.wageRatio * 100)}%</td>
                    <td className="num">{signedMoney(y.transfersIn - y.transfersOut)}</td>
                    <td className="num">{money(y.cashEnd)}</td>
                    <td>{y.fine > 0 ? <span className="badge injury">Multa {money(y.fine)}</span> : <span className="badge green">OK</span>}</td>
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
