import { useState } from 'react';
import { CALENDAR, MONEY } from '../../engine/config';
import { maxLoan, repayBankLoan, takeBankLoan, taxesFor, weeklyCosts, weeklyInstalment } from '../../engine/agent/agency';
import { seasonAccounts } from '../../engine/agent/agent';
import type { FinanceCategory } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { act } from '../components/act';
import { BarList, LineChart } from '../components/Charts';
import { PlayerLink, TeamLink } from '../components/Links';
import { Card, PageHead, Stat } from '../components/Page';
import { euro, seasonLabel, weekLabel } from '../format';

const CATEGORY: Record<FinanceCategory, string> = { contacts: 'Pranzi di lavoro', commission: 'Commissioni sui contratti', transferFee: 'Quote sui trasferimenti', living: 'Spese quotidiane', travel: 'Viaggi', agentFee: 'Compensi dai club', support: 'Assistenza agli assistiti', scouting: 'Scouting', training: 'Corsi', office: 'Sede', staff: 'Collaboratori', licence: 'Licenza', tax: 'Tasse', loan: 'Prestiti della banca', sponsor: 'Quote sugli sponsor', legal: 'Multe e spese legali', indemnity: 'Indennizzi tra procuratori' };

function BankCard() {
  const game = useGame();
  const { loan } = game.agent;
  const max = maxLoan(game.agent);
  const [amount, setAmount] = useState(max);
  const [weeks, setWeeks] = useState(MONEY.loanWeeks[0]);
  if (loan) {
    return (
      <Card title="Prestito in corso">
        <dl className="kv">
          <dt>Da restituire</dt>
          <dd>{euro(loan.left)}</dd>
          <dt>Rata</dt>
          <dd>{euro(loan.weekly)} a settimana</dd>
        </dl>
        <button style={{ marginTop: 10 }} disabled={game.agent.cash < loan.left} title={game.agent.cash < loan.left ? 'Non hai abbastanza soldi' : ''} onClick={() => void act(repayBankLoan)}>
          Estingui subito
        </button>
      </Card>
    );
  }
  return (
    <Card title="Chiedi un prestito">
      <div className="stack" style={{ gap: 10 }}>
        <label className="field">
          Importo: {euro(Math.min(amount, max))}
          <input type="range" min={max / 10} max={max} step={max / 20} value={Math.min(amount, max)} onChange={(e) => setAmount(Number(e.target.value))} aria-label="Importo" />
        </label>
        <label className="field">
          Durata
          <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            {MONEY.loanWeeks.map((w) => (
              <option key={w} value={w}>
                {w} settimane
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <button onClick={() => void act((g) => takeBankLoan(g, Math.min(amount, max), weeks))} data-testid="loan">
            Chiedi il prestito
          </button>
          <span className="muted small">
            {euro(weeklyInstalment(Math.min(amount, max), weeks))} a settimana, interesse del {MONEY.loanRate * 100}% l’anno
          </span>
        </div>
      </div>
    </Card>
  );
}

export function AccountsPage() {
  const game = useGame();
  const { season, week } = game.meta;
  const agent = game.agent;
  const seasons = [...new Set([season, ...agent.ledger.map((e) => e.season)])].sort((a, b) => b - a);
  const costs = weeklyCosts(agent);
  const tax = taxesFor(game, season);
  const [shown, setShown] = useState(season);
  const accounts = seasonAccounts(game, shown);
  const entries = agent.ledger.filter((e) => e.season === shown).reverse();
  const list = (sign: 1 | -1) =>
    (Object.entries(accounts.byCategory) as [FinanceCategory, number][]).filter(([, v]) => v * sign > 0).map(([k, v]) => ({ label: CATEGORY[k], value: Math.abs(v) }));
  const max = Math.max(1, ...list(1).map((r) => r.value), ...list(-1).map((r) => r.value));
  // Instalments due next summer: contracts and mandates that go on.
  const next = agent.deals.filter((d) => d.expiresSeason > season && d.paidSeason <= season && agent.mandates.some((m) => m.playerId === d.playerId && m.expiresSeason > season));
  const history = agent.cashHistory.slice(-CALENDAR.weeksPerYear);
  const step = Math.max(1, Math.ceil(history.length / 12));
  const points = history.filter((_, i) => (history.length - 1 - i) % step === 0).map((h) => ({ label: `S${h.week}`, value: Math.round(h.cash / 100) / 10 }));

  return (
    <>
      <PageHead eyebrow="Agenzia" title="Finanze">
        <select value={shown} onChange={(e) => setShown(Number(e.target.value))} aria-label="Stagione">
          {seasons.map((s) => (
            <option key={s} value={s}>
              {seasonLabel(s)}
            </option>
          ))}
        </select>
      </PageHead>
      {agent.cash < 0 && <div className="notice warn">Il conto è in rosso da {agent.redWeeks} {agent.redWeeks === 1 ? 'settimana' : 'settimane'}: dopo {MONEY.redWeeks} l’agenzia fallisce. Incassa una commissione, taglia le spese o chiedi un prestito.</div>}
      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <Stat label="Conto" value={euro(agent.cash)} />
        <Stat label={`Entrate ${seasonLabel(shown)}`} value={euro(accounts.income)} />
        <Stat label={`Uscite ${seasonLabel(shown)}`} value={euro(accounts.expenses)} />
        <Stat label="Spese regolari fino a giugno" value={euro((CALENDAR.weeksPerYear + 1 - week) * costs.total)} delta={`${euro(costs.total)} a settimana`} />
      </div>
      <div className="grid grid-2">
        <Card title="Tasse e spese fisse">
          <dl className="kv">
            <dt>Tasse previste a luglio (utile finora {euro(tax.profit)})</dt>
            <dd data-testid="tax">{euro(tax.tax)}</dd>
            <dt>Spese quotidiane</dt>
            <dd>{euro(costs.living)} a settimana</dd>
            <dt>Assistenza agli assistiti</dt>
            <dd>{euro(costs.support)} a settimana</dd>
            <dt>Affitto</dt>
            <dd>{euro(costs.office)} a settimana</dd>
            <dt>Collaboratori</dt>
            <dd>{euro(costs.staff)} a settimana</dd>
            <dt>Rata del prestito</dt>
            <dd>{euro(costs.loan)} a settimana</dd>
          </dl>
        </Card>
        <BankCard />
        <Card title="Conto negli ultimi mesi (migliaia di €)">
          <LineChart points={points} format={(v) => `€${String(v).replace('.', ',')}k`} />
        </Card>
        <Card title={`Da dove vengono e dove vanno i soldi · ${seasonLabel(shown)}`}>
          {accounts.income + accounts.expenses === 0 ? (
            <p className="muted small">Nessun movimento.</p>
          ) : (
            <div className="stack">
              <BarList rows={list(1)} max={max} kind="in" format={euro} />
              <BarList rows={list(-1)} max={max} kind="out" format={euro} />
            </div>
          )}
        </Card>
        <Card title="Commissioni in arrivo a luglio" flush>
          {next.length === 0 ? (
            <div className="empty">Nessuna rata prevista: servono contratti trattati da te che continuino la prossima stagione.</div>
          ) : (
            <div className="table-wrap">
              <table className="compact">
                <tbody>
                  {next.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <PlayerLink player={game.players[d.playerId]} />
                      </td>
                      <td>
                        <TeamLink team={game.teams[d.clubId]} size={16} />
                      </td>
                      <td className="small muted">fino al {seasonLabel(d.expiresSeason)}</td>
                      <td className="num">
                        <b>{euro(d.salary * d.commission)}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Movimenti" flush>
          {entries.length === 0 ? (
            <div className="empty">Nessun movimento.</div>
          ) : (
            <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
              <table className="compact" data-testid="ledger">
                <tbody>
                  {entries.map((e, i) => (
                    <tr key={i}>
                      <td className="small muted nowrap">{weekLabel(e.season, e.week)}</td>
                      <td style={{ whiteSpace: 'normal' }}>{e.text}</td>
                      <td className={`num nowrap ${e.amount > 0 ? 't-good' : ''}`}>
                        {e.amount > 0 ? '+' : ''}
                        {euro(e.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
