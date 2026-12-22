import { Mic, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { SPONSORS } from '../../engine/config';
import { giveInterview, interviewChance, interviewObstacle, setSocial } from '../../engine/agent/media';
import { searchSponsors, sponsorObstacle, sponsorsOf } from '../../engine/agent/sponsors';
import type { InterviewTone, Mandate, Player, SocialStyle } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { euro, fullName, percent, seasonLabel } from '../format';
import { act } from './act';
import { TrustBar } from './AgentActions';
import { Card, Modal } from './Page';

const SOCIAL: Record<SocialStyle, string> = { riservato: 'Riservato', normale: 'Normale', provocatorio: 'Provocatorio' };
const SOCIAL_HELP: Record<SocialStyle, string> = {
  riservato: 'Meno popolare, ma la condotta migliora e le crisi sono rarissime.',
  normale: 'Un uso misurato, con qualche rischio.',
  provocatorio: 'Molto più popolare, ma la condotta peggiora e le crisi sono frequenti.',
};
const TONES: { id: InterviewTone; label: string; help: string }[] = [
  { id: 'elogio', label: 'Parla bene del club', help: 'Migliora il rapporto con il direttore sportivo e la condotta.' },
  { id: 'ambizione', label: 'Sogna un grande club', help: 'Lo rende famoso e può attirare offerte, ma il suo club si irrita.' },
  { id: 'difesa', label: 'Chiede più rispetto', help: 'Lui si sente difeso, il club meno.' },
];

export function SocialSelect({ playerId, value }: { playerId: number; value: SocialStyle }) {
  const choose = (social: SocialStyle) => void act((g) => setSocial(g, playerId, social));
  return (
    <select value={value} title={SOCIAL_HELP[value]} onChange={(e) => choose(e.target.value as SocialStyle)} aria-label="Uso dei social" data-testid="social">
      {(Object.keys(SOCIAL) as SocialStyle[]).map((s) => (
        <option key={s} value={s}>
          {SOCIAL[s]}
        </option>
      ))}
    </select>
  );
}

function InterviewModal({ player, onClose }: { player: Player; onClose: () => void }) {
  const game = useGame();
  return (
    <Modal title={`Intervista a ${fullName(player)}`} onClose={onClose}>
      <p className="muted small">
        Costa un giorno. Va bene circa {Math.round(interviewChance(game) * 20) * 5} volte su 100: contano marketing e contatti. Se va male, ne risentono condotta e rapporto con il club.
      </p>
      <div className="stack" style={{ gap: 10 }}>
        {TONES.map((t) => (
          <div key={t.id}>
            <button onClick={() => void act((g) => giveInterview(g, player.id, t.id)).then(onClose)} data-testid={`tone-${t.id}`}>
              {t.label}
            </button>
            <div className="muted small">{t.help}</div>
          </div>
        ))}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button onClick={onClose}>Annulla</button>
      </div>
    </Modal>
  );
}

/** Interview and search for sponsors. */
export function ImageActions({ player, small }: { player: Player; small?: boolean }) {
  const game = useGame();
  const [talking, setTalking] = useState(false);
  const interview = interviewObstacle(game, player);
  const sponsor = sponsorObstacle(game, player);
  const size = small ? 'btn-sm' : '';
  return (
    <>
      <button className={size} disabled={!!sponsor} title={sponsor ?? 'Presentalo alle aziende (1 giorno)'} onClick={() => void act((g) => searchSponsors(g, player.id))} data-testid="search-sponsors">
        <Sparkles size={14} /> Cerca sponsor
      </button>
      <button className={size} disabled={!!interview} title={interview ?? 'Organizza un’intervista (1 giorno)'} onClick={() => setTalking(true)} data-testid="interview">
        <Mic size={14} /> Intervista
      </button>
      {talking && <InterviewModal player={player} onClose={() => setTalking(false)} />}
    </>
  );
}

/** Fame, conduct, social networks and sponsors of a client. */
export function ImageCard({ player, mandate }: { player: Player; mandate: Mandate }) {
  const game = useGame();
  const deals = sponsorsOf(game, player.id);
  return (
    <Card title="Immagine">
      <dl className="kv" data-testid="image">
        <dt>Popolarità</dt>
        <dd>
          <TrustBar value={mandate.fame} title="Popolarità: dipende da squadra, livello, prestazioni, social e dal tuo marketing" />
        </dd>
        <dt>Condotta</dt>
        <dd>
          <TrustBar value={mandate.conduct} title={`Condotta: sotto ${SPONSORS.conductClause} gli sponsor se ne vanno`} />
        </dd>
        <dt>Social</dt>
        <dd>
          <SocialSelect playerId={player.id} value={mandate.social} />
        </dd>
        {deals.map((s) => (
          <span key={s.id} style={{ display: 'contents' }}>
            <dt>{s.brand}</dt>
            <dd>
              {euro(s.yearly)} l’anno, a te il {percent(s.share)}, fino al {seasonLabel(s.expiresSeason)}
            </dd>
          </span>
        ))}
      </dl>
      <p className="muted small">{SOCIAL_HELP[mandate.social]}</p>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <ImageActions player={player} />
      </div>
    </Card>
  );
}
