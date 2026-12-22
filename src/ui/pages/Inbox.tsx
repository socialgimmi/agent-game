import { Banknote, FileSignature, Handshake, Info, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { markRead } from '../../engine/agent/agent';
import type { AgentMessage, MessageKind } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { PageHead } from '../components/Page';
import { weekLabel } from '../format';
import { navigate } from '../router';

const ICON: Record<MessageKind, ReactNode> = {
  offer: <Handshake size={16} />,
  client: <UserRound size={16} />,
  mandate: <FileSignature size={16} />,
  money: <Banknote size={16} />,
  info: <Info size={16} />,
};

export function MessageList({ messages }: { messages: AgentMessage[] }) {
  const game = useGame();
  const mutate = useGameStore((s) => s.mutate);
  const open = async (m: AgentMessage) => {
    if (!m.read) await mutate((g) => markRead(g, m.id));
    const pending = m.offerId !== undefined && game.agent.offers.some((o) => o.id === m.offerId && o.status === 'pending');
    if (pending) navigate('/trattative');
    else if (m.playerId !== undefined && game.players[m.playerId]) navigate(`/giocatore/${m.playerId}`);
    else if (m.kind === 'money') navigate('/finanze');
    else if (m.kind === 'mandate') navigate('/assistiti');
  };
  return (
    <ul className="news-list" data-testid="messages">
      {messages.map((m) => (
        <li key={m.id} className={m.read ? undefined : 'mine'}>
          <span className="n-icon">{ICON[m.kind]}</span>
          <span style={{ flex: 1 }}>
            <button className="link-btn" onClick={() => void open(m)} style={{ textAlign: 'left', fontWeight: m.read ? 500 : 700 }}>
              {m.title}
            </button>
            <div className="small muted">{m.text}</div>
          </span>
          <span className="tiny muted nowrap">{weekLabel(m.season, m.week)}</span>
        </li>
      ))}
    </ul>
  );
}

export function InboxPage() {
  const game = useGame();
  const mutate = useGameStore((s) => s.mutate);
  const messages = [...game.agent.messages].reverse();
  const unread = messages.filter((m) => !m.read).length;
  return (
    <>
      <PageHead eyebrow="Agenzia" title="Posta">
        <button disabled={unread === 0} onClick={() => void mutate((g) => markRead(g))}>
          Segna tutti come letti
        </button>
      </PageHead>
      <div className="card flush">{messages.length === 0 ? <div className="empty">Nessun messaggio.</div> : <MessageList messages={messages} />}</div>
    </>
  );
}
