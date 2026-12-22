import { useState } from 'react';
import { AGENT, CALENDAR } from '../../engine/config';
import { seasonAccounts } from '../../engine/agent/agent';
import type { FinanceCategory } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { BarList, LineChart } from '../components/Charts';
import { PlayerLink, TeamLink } from '../components/Links';
import { Card, PageHead, Stat } from '../components/Page';
import { euro, seasonLabel, weekLabel } from '../format';

const CATEGORY: Record<FinanceCategory, string> = { commission: 'Commissioni sui contratti', transferFee: 'Quote sui trasferimenti', living: 'Spese quotidiane', travel: 'Viaggi', agentFee: 'Compensi dai club', support: 'Aiuti agli assistiti' };

export function AccountsPage() {
  const game = useGame();
  const { season, week } = game.meta;
  const agent = game.agent;
  const seasons = [...new Set([season, ...agent.ledger.map((e) => e.season)])].sort((a, b) => b - a);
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
      {agent.cash < 0 && <div className="notice warn">Il conto è in rosso: per viaggiare e conoscere nuovi giocatori devi prima incassare una commissione.</div>}
      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <Stat label="Conto" value={euro(agent.cash)} />
        <Stat label={`Entrate ${seasonLabel(shown)}`} value={euro(accounts.income)} />
        <Stat label={`Uscite ${seasonLabel(shown)}`} value={euro(accounts.expenses)} />
        <Stat label="Spese fisse fino a giugno" value={euro((CALENDAR.weeksPerYear + 1 - week) * AGENT.livingPerWeek)} delta={`${euro(AGENT.livingPerWeek)} a settimana`} />
      </div>
      <div className="grid grid-2">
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
