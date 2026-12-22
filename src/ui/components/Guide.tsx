import { Compass } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { LIMITS, MONEY } from '../../engine/config';
import { weeklyCosts } from '../../engine/agent/agency';
import { actionsLeft, clientsOf } from '../../engine/agent/agent';
import { pendingOffers } from '../../engine/agent/offers';
import { READ_ONLY_STEPS, readTutorial, setTutorialHidden, suggestedPlayers, TUTORIAL_STEPS, tutorialStep } from '../../engine/agent/tutorial';
import type { GameState, TutorialStep } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { euro, fullName } from '../format';
import { href } from '../router';
import { ApproachButton } from './AgentActions';
import { LevelCell, PosBadge } from './Badges';
import { PlayerCell } from './Links';

/** Three players who are easy to convince and to place. */
function Suggestions() {
  const game = useGame();
  const { rev } = useGameStore.getState();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the game is changed in place: `rev` says when
  const players = useMemo(() => suggestedPlayers(game), [game, rev]);
  if (players.length === 0) return <p style={{ margin: 0 }}>{actionsLeft(game, 'meeting') === 0 ? 'Hai finito gli incontri di questa settimana: passa alla successiva.' : 'Questa settimana nessuno senza squadra fa al caso tuo: guarda in Cerca talenti chi ha il contratto in scadenza.'}</p>;
  return (
    <div className="stack" style={{ gap: 8 }} data-testid="guide-players">
      {players.map((p) => (
        <div key={p.id} className="row" style={{ flexWrap: 'wrap' }}>
          <PlayerCell game={game} player={p} size={30} sub={<span>Senza squadra</span>} />
          <PosBadge pos={p.position} />
          <LevelCell game={game} p={p} />
          <span className="spacer" />
          <ApproachButton player={p} small />
        </div>
      ))}
    </div>
  );
}

function content(game: GameState, step: TutorialStep): { title: string; text: ReactNode; link?: { to: string; label: string } } {
  const a = game.agent;
  const clients = clientsOf(game);
  const client = clients.find((p) => p.teamId === null) ?? clients[0];
  switch (step) {
    case 'assistito':
      return {
        title: 'Firma il tuo primo assistito',
        text: (
          <>
            <p>Guadagni solo se rappresenti qualcuno. Chi è senza squadra ha bisogno di aiuto e dice sì più facilmente: qui sotto ce n’è qualcuno che i club cercano. Ogni incontro costa il viaggio, e puoi farne {LIMITS.meeting} a settimana; se uno rifiuta, prova con un altro.</p>
            <Suggestions />
          </>
        ),
        link: { to: '/talenti', label: 'Cerca altri giocatori' },
      };
    case 'club':
      return {
        title: client ? `Trova un club per ${fullName(client)}` : 'Trova un club',
        text:
          client && client.teamId !== null ? (
            <p>{fullName(client)} ha già una squadra. A mercato aperto usa «Cerca club» nella sua scheda; se il contratto scade a giugno puoi usare «Chiedi contratto». Chi è senza squadra, invece, può firmare in ogni momento.</p>
          ) : (
            <p>Nella sua scheda premi «Cerca club»: lo presenti in giro. Senza squadra può firmare anche a mercato chiuso.</p>
          ),
        link: client ? { to: `/giocatore/${client.id}`, label: `Apri la scheda di ${fullName(client)}` } : undefined,
      };
    case 'offerta':
      return a.searches.length > 0
        ? { title: 'Aspetta la risposta dei club', text: <p>I club rispondono con la settimana nuova: premi «Settimana successiva» in alto. Prima puoi ancora incontrare un altro giocatore.</p> }
        : {
            title: 'Riprova con i club',
            text: <p>Per ora non c’è nessuna offerta aperta. Ripeti «Cerca club», oppure rappresenta anche un altro giocatore: più assistiti hai, più occasioni arrivano.</p>,
            link: client ? { to: `/giocatore/${client.id}`, label: `Apri la scheda di ${fullName(client)}` } : undefined,
          };
    case 'contratto':
      return {
        title: 'Tratta e firma il primo contratto',
        text: <p>{pendingOffers(game).length === 1 ? 'È arrivata un’offerta.' : 'Sono arrivate delle offerte.'} Leggi che cosa ne pensa il giocatore, prova a chiedere qualcosa in più (ogni richiesta consuma la pazienza del club), poi firma: incassi la tua commissione.</p>,
        link: { to: '/trattative', label: 'Vai alle trattative' },
      };
    case 'conti':
      return {
        title: 'Tieni d’occhio i conti',
        text: (
          <p>
            Hai firmato il primo contratto. Ogni settimana spendi {euro(weeklyCosts(a).total)} e hai {euro(a.cash)} sul conto; a ogni nuova stagione incassi la rata dei contratti ancora in corso, e a luglio paghi le tasse. Dopo {MONEY.redWeeks} settimane di fila in rosso l’agenzia fallisce.
          </p>
        ),
        link: { to: '/finanze', label: 'Apri le finanze' },
      };
    case 'crescere':
      return {
        title: 'Fai crescere l’agenzia',
        text: (
          <p>
            La reputazione apre giocatori e club migliori: cresce con i contratti e gli obiettivi della stagione. Per arrivare più in alto ti servirà la <a href={href('/agenzia')}>licenza nazionale</a>. Osserva partite nella pagina <a href={href('/scouting')}>Scouting</a> per capire chi vale, e rispondi ai problemi dei tuoi assistiti: se perdono fiducia, gli altri <a href={href('/rivali')}>procuratori</a> te li portano via.
          </p>
        ),
        link: { to: '/profilo', label: 'Guarda gli obiettivi' },
      };
  }
}

/** Guide of the first weeks, at the top of every page. */
export function Guide() {
  const game = useGame();
  const { mutate } = useGameStore.getState();
  const step = tutorialStep(game);
  if (!step) return null;
  const { title, text, link } = content(game, step);
  return (
    <section className="guide" aria-label="Guida" data-testid="guide" data-step={step}>
      <div className="row">
        <Compass size={18} />
        <b>{title}</b>
        <span className="muted small">
          Guida, passo {TUTORIAL_STEPS.indexOf(step) + 1} di {TUTORIAL_STEPS.length}
        </span>
        <span className="spacer" />
        <button className="btn-sm btn-ghost" onClick={() => void mutate((g) => setTutorialHidden(g, true))} title="Puoi riaprirla dal tuo profilo" data-testid="guide-hide">
          Nascondi
        </button>
      </div>
      {text}
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {READ_ONLY_STEPS.includes(step) && (
          <button className="btn-sm btn-primary" onClick={() => void mutate((g) => readTutorial(g, step))} data-testid="guide-read">
            Ho capito
          </button>
        )}
        {link && (
          <a className="small" href={href(link.to)} data-testid="guide-link">
            {link.label}
          </a>
        )}
      </div>
    </section>
  );
}
