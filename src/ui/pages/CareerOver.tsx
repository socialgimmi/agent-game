import { agentLevel, agentName } from '../../engine/agent/agent';
import { useGame, useGameStore } from '../../store/gameStore';
import { Milestones } from '../components/Goals';
import { Card, PageHead, Stat } from '../components/Page';
import { euro, LEVEL_LABEL, seasonLabel, weekLabel } from '../format';

/** Recap shown after the bankruptcy, in place of the agency's pages. */
export function CareerOverPage() {
  const game = useGame();
  const a = game.agent;
  const over = a.over!;
  const best = Math.max(...a.cashHistory.map((h) => h.cash), a.cash);
  return (
    <>
      <PageHead eyebrow={weekLabel(over.season, over.week)} title="Carriera finita" />
      <div className="notice warn" data-testid="over">
        {a.agency} di {agentName(a)} è in bancarotta: il conto è rimasto in rosso troppo a lungo e la federazione ha ritirato la licenza.
      </div>
      <div className="grid grid-4" style={{ margin: '16px 0' }}>
        <Stat label="Livello raggiunto" value={LEVEL_LABEL[agentLevel(a).id]} />
        <Stat label="Reputazione" value={Math.round(a.reputation)} />
        <Stat label="Contratti firmati" value={a.signed} />
        <Stat label="Conto migliore" value={euro(best)} />
      </div>
      <div className="grid grid-2">
        <Card title="Traguardi">
          <Milestones />
        </Card>
        <Card title="Le tue stagioni" flush>
          {game.reviews.length === 0 ? (
            <div className="empty">Nessuna stagione completata.</div>
          ) : (
            <table className="compact">
              <thead>
                <tr>
                  <th>Stagione</th>
                  <th className="num">Assistiti</th>
                  <th className="num">Contratti</th>
                  <th className="num">Entrate</th>
                </tr>
              </thead>
              <tbody>
                {game.reviews.map((r) => (
                  <tr key={r.season}>
                    <td>{seasonLabel(r.season)}</td>
                    <td className="num">{r.agent.clients}</td>
                    <td className="num">{r.agent.deals}</td>
                    <td className="num">{euro(r.agent.income)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      <p className="row" style={{ marginTop: 16 }}>
        <button className="btn-primary" onClick={() => useGameStore.getState().closeGame()}>
          Torna al menu e ricomincia
        </button>
        <span className="muted small">Il mondo resta consultabile dal menu; se hai una copia salvata, puoi ripartire da lì.</span>
      </p>
    </>
  );
}
