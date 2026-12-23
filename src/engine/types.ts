/**
 * Data model of the game. Everything here is plain, JSON-serialisable data:
 * the whole GameState can be stored in IndexedDB or exported to a file as is.
 *
 * Extension points for later features (cups, several leagues, promotion):
 * - every fixture, match and stat line carries a `competitionId`;
 * - competitions are a list, with a `type` and their own team list;
 * - teams carry a `leagueId`, so several leagues can coexist.
 */

import type { RngState } from './rng';

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

/** Role: POR = portiere, DIF = difensore, CEN = centrocampista, ATT = attaccante. */
export type Role = 'POR' | 'DIF' | 'CEN' | 'ATT';
export const ROLES: readonly Role[] = ['POR', 'DIF', 'CEN', 'ATT'];

/**
 * Playing position (finer than Role). Internal ids are English to avoid
 * clashes with Role names; Italian labels live in positions.ts:
 * GK portiere, LB/RB terzini, CB difensore centrale, DM centrocampista
 * difensivo, CM centrocampista centrale, AM centrocampista offensivo,
 * LW/RW ali, ST centravanti.
 */
export type Position = 'GK' | 'LB' | 'CB' | 'RB' | 'DM' | 'CM' | 'AM' | 'LW' | 'RW' | 'ST';
export const POSITIONS: readonly Position[] = ['GK', 'LB', 'CB', 'RB', 'DM', 'CM', 'AM', 'LW', 'RW', 'ST'];

export type AttributeKey =
  // Fisici
  | 'pace' // velocità
  | 'stamina' // resistenza
  | 'strength' // forza
  // Attacco
  | 'finishing' // finalizzazione
  | 'longShots' // tiro da fuori
  | 'heading' // colpo di testa
  // Tecnica e costruzione
  | 'passing' // passaggio
  | 'vision' // visione di gioco
  | 'crossing' // cross
  | 'dribbling' // dribbling
  | 'ballControl' // controllo di palla
  // Difesa
  | 'tackling' // contrasto
  | 'marking' // marcatura
  | 'positioning' // posizione (anche del portiere)
  // Mentale
  | 'composure' // freddezza
  // Portiere
  | 'diving' // tuffo
  | 'handling' // presa
  | 'reflexes'; // riflessi

export const ATTRIBUTE_KEYS: readonly AttributeKey[] = [
  'pace',
  'stamina',
  'strength',
  'finishing',
  'longShots',
  'heading',
  'passing',
  'vision',
  'crossing',
  'dribbling',
  'ballControl',
  'tackling',
  'marking',
  'positioning',
  'composure',
  'diving',
  'handling',
  'reflexes',
];

/** Attribute groups, for display. */
export const ATTRIBUTE_GROUPS: readonly { id: string; keys: readonly AttributeKey[] }[] = [
  { id: 'Fisico', keys: ['pace', 'stamina', 'strength'] },
  { id: 'Attacco', keys: ['finishing', 'longShots', 'heading'] },
  { id: 'Tecnica', keys: ['passing', 'vision', 'crossing', 'dribbling', 'ballControl'] },
  { id: 'Difesa', keys: ['tackling', 'marking', 'positioning'] },
  { id: 'Mentalità', keys: ['composure'] },
  { id: 'Portiere', keys: ['diving', 'handling', 'reflexes'] },
];

/** All attributes are integers in 0-100. */
export type Attributes = Record<AttributeKey, number>;

export interface Contract {
  /** Yearly salary, in currency units. */
  salary: number;
  /** Last season covered by the contract (inclusive). */
  expiresSeason: number;
  /** Release clause: any club paying it gets the player. */
  clause?: number;
  /** Place in the squad agreed by the agent, above the one the club had in mind: the coach takes it into account. */
  role?: SquadRole;
}

export interface Injury {
  type: string;
  /** Matches the player will still miss. */
  matchesRemaining: number;
}

/** One stat line per player, season, competition and team. */
export interface PlayerSeasonStats {
  season: number;
  competitionId: string;
  teamId: number;
  appearances: number;
  starts: number;
  minutes: number;
  goals: number;
  assists: number;
  shots: number;
  yellowCards: number;
  redCards: number;
  /** Goalkeepers only, but tracked for everyone for simplicity. */
  cleanSheets: number;
  goalsConceded: number;
  saves: number;
  /** Sum of match ratings (divide by appearances for the average). */
  ratingSum: number;
}

/** Compact totals of a player's older seasons (keeps saves small). */
export interface OlderStats {
  seasons: number;
  appearances: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  ratingSum: number;
}

/** Snapshot taken at the end of each season, for the player's history page. */
export interface RatingSnapshot {
  season: number;
  age: number;
  ovr: number;
  teamId: number | null;
}

/** First team or youth academy ("Primavera"). */
export type SquadType = 'senior' | 'youth';

export interface Loan {
  /** Club that owns the player and gets him back at the end of the loan. */
  fromTeamId: number;
  /** Last season of the loan (he returns when it ends). */
  untilSeason: number;
  /** Academy player sent out to play first-team football: he returns to the academy. */
  youth?: boolean;
}

export interface Player {
  id: number;
  firstName: string;
  lastName: string;
  /** Fictional nationality (see generator/regions.ts). */
  regionId: string;
  birthYear: number;
  /** Macro role (always the role of `position`). */
  role: Role;
  /** Natural playing position. */
  position: Position;
  /** Other positions he can play almost as well (0-2). */
  altPositions?: Position[];
  attrs: Attributes;
  /** Hidden: the OVR the player can reach at his peak. Never shown in the UI. */
  potential: number;
  /** Team id, or null for free agents. */
  teamId: number | null;
  contract: Contract;
  /** Market value, recomputed after rating changes. */
  value: number;
  /** 0-100, 100 = fully rested. */
  fitness: number;
  injury: Injury | null;
  /** Matches left to serve for a red card or accumulated yellows. */
  suspension: number;
  /** Yellow cards accumulated towards the next ban in the current season. */
  yellowAccum: number;
  stats: PlayerSeasonStats[];
  history: RatingSnapshot[];
  retired: boolean;
  retiredSeason?: number;
  /** Season in which the player entered the game world (youth intake etc.). */
  joinedSeason: number;
  /** First team or youth academy. */
  squad: SquadType;
  /** Put on the transfer list by his club (cheaper, attracts offers). */
  transferListed?: boolean;
  /** Set while the player is on loan at `teamId`. */
  loan?: Loan | null;
  /** His coach promised the agent to give him more room, for some weeks. */
  favoured?: boolean;
  /** Promoted from the academy: his first professional contract is still to be agreed with the agent. */
  firstPro?: boolean;
  /** Agent representing the player: USER_AGENT, OTHER_AGENT, the id of a rival, or null/absent if he has none. */
  agentId?: number | null;
  /** Totals of the seasons too old to be kept line by line in `stats`. */
  older?: OlderStats;
  /** Career moves (transfers, loans, releases), oldest first. */
  moves?: PlayerMove[];
  /** National team appearances and goals. */
  caps?: number;
  intlGoals?: number;
  /** Away with the national team at a mid-season tournament (not available). */
  intlAway?: boolean;
  /** Played a summer tournament: starts the next season a little tired. */
  intlTired?: boolean;
}

/** One line of a player's transfer history. */
export interface PlayerMove {
  season: number;
  fromTeamId: number | null;
  toTeamId: number | null;
  fee: number;
  /** 'start' = loan to toTeamId, 'end' = back from loan. */
  loan?: 'start' | 'end';
}

// ---------------------------------------------------------------------------
// Teams and tactics
// ---------------------------------------------------------------------------

export type FormationId =
  | '4-4-2' | '4-3-3' | '4-2-3-1' | '4-1-4-1' | '4-5-1' | '4-3-1-2' | '4-3-2-1' | '4-4-1-1' | '4-2-2-2' | '4-1-2-1-2' | '4-2-4'
  | '3-5-2' | '3-4-3' | '3-4-1-2' | '3-4-2-1' | '3-1-4-2' | '3-2-4-1' | '3-3-3-1' | '3-3-1-3' | '3-2-5' | '3-3-4'
  | '5-3-2' | '5-4-1' | '5-2-3' | '5-1-3-1' | '5-3-1-1';

export interface Tactics {
  formation: FormationId;
  /**
   * Starting XI: one player id per formation slot (same order as the slots in
   * formations.ts), null if the slot is empty.
   */
  lineup: (number | null)[];
  /** Substitutes, in order of preference. */
  bench: number[];
  /** If true the AI picks the lineup before each match (always on: the coach picks it). */
  autoLineup: boolean;
  /** Playing style used by the coach in the last match (his own, adapted to the squad). */
  style?: CoachStyle;
}

// ---------------------------------------------------------------------------
// Coaches
// ---------------------------------------------------------------------------

/** Playing styles: each one strengthens some team units and suits some player profiles. */
export type CoachStyle = 'equilibrato' | 'offensivo' | 'difensivo' | 'possesso' | 'contropiede' | 'pressing';
export const COACH_STYLES: readonly CoachStyle[] = ['equilibrato', 'offensivo', 'difensivo', 'possesso', 'contropiede', 'pressing'];

/**
 * Coach attributes (1-100): tattica (match effect), motivazione (match
 * effect), preparazione atletica (recovery, injuries), sviluppo giovani
 * (growth of young players), disciplina (cards), adattabilità (how much he
 * adapts formation and style to the squad instead of imposing his own).
 */
export type CoachAttributeKey = 'tactics' | 'motivation' | 'fitness' | 'youth' | 'discipline' | 'adaptability';
export const COACH_ATTRIBUTE_KEYS: readonly CoachAttributeKey[] = ['tactics', 'motivation', 'fitness', 'youth', 'discipline', 'adaptability'];

/** One season (or part of it) of a coach at a club. */
export interface CoachSpell {
  season: number;
  teamId: number;
  leagueId: string;
  /** Final league position (unknown for spells cut short). */
  position?: number;
  size?: number;
  /** League matches managed and points won. */
  played: number;
  points: number;
  /** Took over during the season. */
  midSeason?: boolean;
  /** Left during the season (sacked or moved). */
  left?: 'esonerato' | 'dimesso' | 'scadenza';
}

export interface Coach {
  id: number;
  firstName: string;
  lastName: string;
  regionId: string;
  birthYear: number;
  attrs: Record<CoachAttributeKey, number>;
  /** 0-100: how wanted he is (clubs, salary demands). */
  reputation: number;
  style: CoachStyle;
  /** Favourite formations (1-3), the first is his preferred one. */
  formations: FormationId[];
  /** Club, or null when free. */
  teamId: number | null;
  contract: Contract;
  retired: boolean;
  /** Caretaker from the youth staff, appointed after a sacking. */
  interim?: boolean;
  career: CoachSpell[];
  trophies: { season: number; name: string; teamId: number }[];
}

/** Income and expenses of one season, all positive numbers. */
export interface Ledger {
  tickets: number;
  /** European prize money (participation, results, rounds reached). */
  uefa: number;
  /** Financial fair play fines. */
  fines: number;
  seasonTickets: number;
  merch: number;
  tv: number;
  sponsor: number;
  prizes: number;
  transfersIn: number;
  loanIn: number;
  wages: number;
  maintenance: number;
  youth: number;
  training: number;
  interest: number;
  loanRepaid: number;
  investments: number;
  transfersOut: number;
  homeGames: number;
  /** Total spectators of the home games. */
  attendance: number;
  /** Coach wages, severance and compensation paid for coaches. */
  staff?: number;
  /** Compensation received for coaches who left. */
  staffIn?: number;
  /** National cup: gate receipts and prize money. */
  cup?: number;
}

export interface TeamFinances {
  /** Cash in hand: transfers are paid from here, income and wages flow in and out. */
  cash: number;
  /** Maximum total of yearly salaries allowed by the board. */
  wageBudget: number;
  /** Supporter base: drives attendance and merchandising. */
  fans: number;
  stadiumCapacity: number;
  /** Expansion under construction: extra seats available from `readySeason`. */
  stadiumExpansion: { seats: number; readySeason: number } | null;
  /** Average ticket price. */
  ticketPrice: number;
  /** Merchandising (club shops, online store): level 1-5. */
  merchLevel: number;
  /** Youth academy facilities: level 1-5. */
  youthLevel: number;
  /** Training centre (recovery, fewer injuries): level 1-5. */
  trainingLevel: number;
  /** Season-ticket price and holders for the current season. */
  seasonTicketPrice: number;
  seasonTicketHolders: number;
  /** Main sponsor contract. */
  sponsor: SponsorDeal | null;
  /** Bank loan being repaid. */
  bankLoan: BankLoan | null;
  /** Extra TV money for a recently relegated club. */
  parachute: number;
  ledger: Ledger;
  /** TV rights of the current season (league distribution: equal share, merit, history). */
  tvDeal?: number;
  /** European income expected this season (for the board's budgets). */
  euroExpected?: number;
}

export interface SponsorDeal {
  name: string;
  /** Guaranteed money per season. */
  perSeason: number;
  /** Last season covered. */
  untilSeason: number;
}

export interface BankLoan {
  principal: number;
  /** Amount still to repay (principal). */
  remaining: number;
  /** Yearly interest rate on the remaining amount. */
  rate: number;
  /** Principal repaid at every matchday. */
  perDay: number;
}

/** Crest layout, drawn with the club colours. */
export type CrestPattern = 'plain' | 'stripes' | 'halves' | 'hoops' | 'sash' | 'cross';

export interface Team {
  id: number;
  name: string;
  city: string;
  abbrev: string;
  /** Primary and secondary colour (CSS). */
  colors: [string, string];
  leagueId: string;
  /** 0-100: drives budget and, for CPU teams, ambitions. */
  reputation: number;
  /** 1 = top club ... 4 = small club within its league at creation. */
  tier: number;
  crest: CrestPattern;
  /** Long-term reputation the club tends to return to. */
  baseReputation: number;
  /** Group within a league split in groups (Serie C), else null. */
  group: string | null;
  /** Italian zone used to form the Serie C groups. */
  zone?: 'N' | 'C' | 'S';
  finances: TeamFinances;
  tactics: Tactics;
  /** Results of the last seasons (most recent last), for TV money, budgets and European seeding. */
  record?: TeamSeasonRecord[];
  /** Formation familiarity ("affiatamento"), 0-100 per formation used. */
  familiarity?: Partial<Record<FormationId, number>>;
  /** Head coach (every club always has one, possibly a caretaker). */
  coachId?: number | null;
}

/** How far a club went in a European competition. */
export type EuroStage = 'lp' | 'po' | 'r16' | 'qf' | 'sf' | 'f';
export const EURO_STAGES: readonly EuroStage[] = ['lp', 'po', 'r16', 'qf', 'sf', 'f'];

export interface TeamSeasonRecord {
  season: number;
  leagueId: string;
  level: number;
  position: number;
  size: number;
  /** European competition played and last stage reached ('w' = won). */
  euro?: { compId: string; stage: EuroStage | 'w'; points: number };
}

// ---------------------------------------------------------------------------
// Competitions, fixtures, matches
// ---------------------------------------------------------------------------

export type CompetitionType = 'league' | 'cup' | 'europe';

export interface Competition {
  id: string;
  name: string;
  type: CompetitionType;
  season: number;
  teamIds: number[];
  /** National cups: country and first-round bracket (pairs; null = bye). */
  country?: string;
  bracket?: (number | null)[];
}

export interface Fixture {
  id: number;
  competitionId: string;
  season: number;
  /** 1-based round ("giornata") of its competition. */
  round: number;
  /** Global matchday shared by all leagues (x.5 = midweek, European nights). */
  day: number;
  homeId: number;
  awayId: number;
  /** Set once the match is played. */
  result: { homeGoals: number; awayGoals: number } | null;
  /** European competitions: phase ('lp' = league phase) and knockout tie. */
  stage?: EuroStage;
  /** Knockout ties: 0-based index of the tie in its stage, and leg (1 or 2; finals have no leg). */
  tie?: number;
  leg?: 1 | 2;
  /** Neutral venue (finals). */
  neutral?: boolean;
  /** Penalty shoot-out [home, away] that decided the tie. */
  shootout?: [number, number];
  /** National cups: round index (0 = first round), counted from the final backwards via cupRoundName. */
  cupRound?: number;
}

export type MatchEventType =
  | 'goal'
  | 'ownGoal'
  | 'penaltyGoal'
  | 'shotSaved'
  | 'shotWide'
  | 'shotBlocked'
  | 'yellow'
  | 'red'
  | 'injury'
  | 'sub';

export interface MatchEvent {
  /** Minute of play (45 or 90 during added time, see `added`). */
  minute: number;
  /** Minutes of added time (shown as 90+2). */
  added?: number;
  type: MatchEventType;
  teamId: number;
  playerId: number;
  /** Assist for goals, incoming player for substitutions. */
  otherPlayerId?: number;
  /** Score after the event [home, away] (useful for the replay). */
  score?: [number, number];
  /** Injuries: type and matches missed. */
  injury?: Injury;
  /** Red card from a second yellow. */
  secondYellow?: boolean;
}

export interface TeamMatchStats {
  goals: number;
  shots: number;
  shotsOnTarget: number;
  /** 0-100. */
  possession: number;
  yellowCards: number;
  redCards: number;
}

export interface PlayerMatchLine {
  playerId: number;
  teamId: number;
  /** Role of the slot he played in (his first slot if moved). */
  role: Role;
  /** Position of that slot. */
  pos?: Position;
  started: boolean;
  minutes: number;
  goals: number;
  assists: number;
  shots: number;
  saves: number;
  /** Goals conceded by his team while he was on the pitch. */
  goalsConceded: number;
  yellow: number;
  red: number;
  /** Match rating, 1-10. */
  rating: number;
}

export interface MatchResult {
  fixtureId: number;
  competitionId: string;
  season: number;
  round: number;
  homeId: number;
  awayId: number;
  homeGoals: number;
  awayGoals: number;
  events: MatchEvent[];
  home: TeamMatchStats;
  away: TeamMatchStats;
  players: PlayerMatchLine[];
}

export interface StandingRow {
  teamId: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
  /** Last results, most recent last: 'W' | 'D' | 'L'. */
  form: ('W' | 'D' | 'L')[];
}

// ---------------------------------------------------------------------------
// History and save
// ---------------------------------------------------------------------------

export interface SeasonAwards {
  championId: number;
  topScorer: { playerId: number; teamId: number; goals: number } | null;
  bestPlayer: { playerId: number; teamId: number } | null;
}

export interface PlayoffTie {
  round: string;
  homeId: number;
  awayId: number;
  /** Scores of each leg [home team goals, away team goals] from the home team's point of view. */
  legs: [number, number][];
  winnerId: number;
  note?: string;
}

export interface PlayoffRecord {
  name: string;
  leagueId: string;
  ties: PlayoffTie[];
  winnerId: number;
  /** What the winner gets (promotion, staying up...). */
  outcome: string;
}

export interface SeasonSummary {
  season: number;
  competitionId: string;
  leagueId: string;
  awards: SeasonAwards;
  table: StandingRow[];
  promoted: number[];
  relegated: number[];
  playoffs: PlayoffRecord[];
}

export interface TransferRecord {
  season: number;
  playerId: number;
  fromTeamId: number | null;
  toTeamId: number | null;
  fee: number;
  /** A loan (toTeamId borrows the player from fromTeamId), or its end. */
  loan?: 'start' | 'end';
}

export type SeasonPhase = 'regular' | 'seasonOver' | 'offseason';

export type NewsKind = 'award' | 'retirement' | 'transfer' | 'contract' | 'youth' | 'progression' | 'info' | 'coach' | 'rumor';

/** A line of the world's news feed (end of season summary, market moves...). */
export interface NewsItem {
  season: number;
  kind: NewsKind;
  text: string;
  /** Teams and players involved (used to filter and link). */
  teamIds?: number[];
  playerIds?: number[];
}

export interface GameMeta {
  /** Save format version, for future migrations. */
  version: number;
  saveId: string;
  saveName: string;
  seed: string;
  season: number;
  phase: SeasonPhase;
  /** Week of the agent's year, 1-52: summer weeks first, then one week per matchday. */
  week: number;
  /** Market days elapsed (rounds in the season, market days in the off-season). */
  marketDay: number;
  createdAt: number;
  updatedAt: number;
  /**
   * Incremented on every save. Several browser tabs can play the same save:
   * a tab whose copy is older than the stored revision reloads it first.
   */
  revision?: number;
}

export interface GameState {
  meta: GameMeta;
  rngState: RngState;
  teams: Team[];
  players: Record<number, Player>;
  nextPlayerId: number;
  competitions: Competition[];
  fixtures: Fixture[];
  /** Results of the current season, keyed by fixture id. */
  results: Record<number, MatchResult>;
  history: SeasonSummary[];
  transfers: TransferRecord[];
  news: NewsItem[];
  /** The user: agent, clients, offers, accounts. */
  agent: AgentState;
  /** Players the user is following. */
  shortlist: number[];
  /** Past European competitions (most recent last). */
  europe: EuroSummary[];
  /** National teams, their matches and tournaments. */
  intl: IntlState;
  /** Coaches (employed, free and retired). */
  coaches: Record<number, Coach>;
  nextCoachId: number;
  /** Past national cups (most recent last). */
  cups: CupSummary[];
  /** End-of-season reviews (most recent last). */
  reviews: SeasonReview[];
}

/** Final record of one national cup. */
export interface CupSummary {
  season: number;
  compId: string;
  country: string;
  name: string;
  winnerId: number;
  runnerUpId: number;
  /** Ties from the first round to the final. */
  ties: PlayoffTie[];
  topScorer: { playerId: number; teamId: number; goals: number } | null;
}

/** End-of-season review: every winner and the agency's season. */
export interface SeasonReview {
  season: number;
  leagues: { leagueId: string; competitionId: string; name: string; championId: number; runnerUpId: number | null; topScorer: SeasonAwards['topScorer'] }[];
  cups: { compId: string; name: string; winnerId: number; runnerUpId: number }[];
  europe: { compId: string; name: string; winnerId: number; runnerUpId: number }[];
  intl: { id: string; name: string; winnerId: string; runnerUpId: string }[];
  agent: {
    clients: number;
    deals: number;
    income: number;
    expenses: number;
    cash: number;
    reputation: number;
    /** Best season among the clients (average rating). */
    bestClient: { playerId: number; rating: number } | null;
  };
}

/** Final record of one European competition. */
export interface EuroSummary {
  season: number;
  compId: string;
  winnerId: number;
  runnerUpId: number;
  /** League phase table. */
  table: StandingRow[];
  /** Knockout ties, in bracket order (playoff, round of 16, quarters, semis, final). */
  ties: PlayoffTie[];
  topScorer: { playerId: number; teamId: number; goals: number } | null;
}

// ---------------------------------------------------------------------------
// National teams (CPU only)
// ---------------------------------------------------------------------------

export interface IntlMatch {
  id: number;
  /** 'friendly', qualifiers ('wcq', 'eurq') or a tournament id ('wc', 'euro', 'copa', 'afcon'). */
  compId: string;
  season: number;
  /** Group label for group matches; knockout stage name otherwise ('QF', 'SF', 'F'...). */
  stage: string;
  homeId: string;
  awayId: string;
  homeGoals: number;
  awayGoals: number;
  pens?: [number, number];
  neutral?: boolean;
  /** Goal scorers (player ids, one entry per goal) of each side. */
  homeScorers: number[];
  awayScorers: number[];
}

export interface IntlTournament {
  id: string;
  season: number;
  name: string;
  hostId: string;
  groups: { name: string; teams: string[] }[];
  winnerId: string;
  runnerUpId: string;
  topScorer: { playerId: number; nationId: string; goals: number } | null;
}

export interface NationState {
  id: string;
  /** Elo-like strength rating, updated after every match. */
  elo: number;
  /** Players of the last call-up. */
  squad: number[];
  titles: { compId: string; season: number }[];
}

export interface IntlState {
  nations: Record<string, NationState>;
  /** Matches of the current and previous season. */
  matches: IntlMatch[];
  tournaments: IntlTournament[];
  /** Qualifying groups (current and previous season). */
  qualifiers: { compId: string; season: number; groups: { name: string; teams: string[] }[] }[];
  nextMatchId: number;
}

// ---------------------------------------------------------------------------
// The agent (the user)
// ---------------------------------------------------------------------------

/** `Player.agentId` of the user's clients, and of players who want an agent and have not been given one yet (only while a season is prepared); rivals have ids from 1. */
export const USER_AGENT = 0;
export const OTHER_AGENT = -1;

export type AgentBackground = 'exCalciatore' | 'avvocato' | 'commerciale' | 'giornalista';
export const AGENT_BACKGROUNDS: readonly AgentBackground[] = ['exCalciatore', 'avvocato', 'commerciale', 'giornalista'];

export type AgentSkillKey = 'negotiation' | 'scouting' | 'charisma' | 'legal' | 'marketing' | 'network';
export const AGENT_SKILLS: readonly AgentSkillKey[] = ['negotiation', 'scouting', 'charisma', 'legal', 'marketing', 'network'];

/** Right to represent a player, until the end of `expiresSeason`. */
export interface Mandate {
  playerId: number;
  startSeason: number;
  expiresSeason: number;
  /** Agent's share of the yearly salary of the contracts he negotiates (0.05 = 5%). */
  commission: number;
  /** 0-100: how much the player trusts the agent. */
  trust: number;
  /** Club at the last weekly check (to notice moves decided by others). */
  teamId: number | null;
  /** 0-100: how happy the player is. */
  morale: number;
  promises: ClientPromise[];
  /** Matches of the current season already counted (his club's and those he started). */
  seen: { season: number; teamId: number | null; matches: number; starts: number };
  /** Matches in a row he has not started. */
  bench: number;
  /** Absolute weeks of the last event and of the last rumour spread by the agent. */
  lastEvent?: number;
  rumorWeek?: number;
  /** 0-100: how popular he is with the public, and how good his behaviour looks. */
  fame: number;
  conduct: number;
  /** How he uses the social networks. */
  social: SocialStyle;
  /** Absolute weeks of the last interview and of the last search for sponsors. */
  interviewWeek?: number;
  sponsorWeek?: number;
  /** Largest share of the sponsors' money agreed with him (missing: the usual one). */
  sponsorShare?: number;
  /** Personal assistance included in the mandate (index of MANDATES.care). */
  care?: number;
  /** He may leave in June if he does not trust the agent. */
  exit?: boolean;
  /** Minors: the agent agreed not to move him away from home. */
  nearHome?: boolean;
  /** Minors: commission agreed from the season he comes of age: the mandate goes on. */
  adultCommission?: number;
  /** The agent has been warned that trust is low. */
  warned?: boolean;
}

/** Everything the agent and a player (or the family of a minor) can agree on. */
export interface MandateTerms {
  commission: number;
  years: number;
  /** Paid by the agent when he signs: to the player, or for the studies of a minor. */
  gift?: number;
  sponsorShare?: number;
  care?: number;
  exit?: boolean;
  /** What the agent promises to get the mandate. */
  promises?: PromiseKind[];
  nearHome?: boolean;
  adultCommission?: number;
}

/** Negotiation of a mandate, after the first meeting. */
export interface MandateTalk {
  playerId: number;
  week: number;
  expiresWeek: number;
  /** Agent he had at the first meeting. */
  previous: number | null;
  /** Hidden: how convincing a proposal must be (0-1). */
  threshold: number;
  /** Hidden: refusals left before he walks away. */
  patience: number;
  /** Best chance among the proposals already refused. */
  floor: number;
  /** Terms he said he would sign. */
  counter?: MandateTerms;
  log: { who: 'agent' | 'player'; text: string }[];
}

/** A contract negotiated by the agent: pays a commission every season while it lasts. */
export interface CommissionDeal {
  id: number;
  playerId: number;
  clubId: number;
  season: number;
  salary: number;
  commission: number;
  expiresSeason: number;
  /** Yearly bonus for appearances in the contract. */
  bonus?: number;
  /** Last season whose instalment has been paid. */
  paidSeason: number;
}

export type ContractOfferKind = 'renewal' | 'firstPro' | 'transfer' | 'free' | 'loan';
export type ContractOfferStatus = 'pending' | 'signed' | 'refused' | 'withdrawn' | 'expired';
export type SquadRole = 'titolare' | 'rotazione' | 'riserva';
/** From the last to the first. */
export const SQUAD_ROLES: readonly SquadRole[] = ['riserva', 'rotazione', 'titolare'];

/** Everything the agent and a club can negotiate. */
export interface OfferTerms {
  /** Yearly salary. */
  salary: number;
  years: number;
  /** Paid once to the player when he signs. */
  signingBonus: number;
  /** Paid at the end of a season with enough appearances. */
  bonus: number;
  /** Release clause: any club paying it gets the player (0 = none). */
  clause: number;
  /** Agency's share of the fee when the club sells the player (0.03 = 3%). */
  sellOn: number;
  /** Paid once by the club to the agent. */
  agentFee: number;
  /** Place in the squad promised to the player. */
  squadRole: SquadRole;
}

/** A club's contract offer to one of the agent's clients. */
export interface ContractOffer extends OfferTerms {
  id: number;
  kind: ContractOfferKind;
  playerId: number;
  clubId: number;
  /** Absolute weeks (see absoluteWeek) of arrival and expiry. */
  week: number;
  expiresWeek: number;
  /** Fee agreed between the clubs (transfers). */
  fee: number;
  /** What the player is worth in this club's league. */
  value: number;
  /** Place the club had in mind, whatever is agreed later. */
  naturalRole: SquadRole;
  status: ContractOfferStatus;
  /** Hidden: the most the whole package may cost the club per year. */
  maxCost: number;
  /** Hidden: yearly cost the club would accept right now; grows round after round. */
  tolerance: number;
  /** Hidden: refusals the club still accepts. */
  patience: number;
  /** Requests made by the agent so far. */
  rounds: number;
  /** The agent already spoke of other clubs in these talks. */
  bluffed?: boolean;
  /** Absolute week of the last auction. */
  auctionWeek?: number;
  /** What was said, oldest first. */
  log: { who: 'club' | 'agent'; text: string }[];
  /** The club's last answer. */
  note?: string;
}

// --- People -----------------------------------------------------------------

export type Priority = 'soldi' | 'minutaggio' | 'citta' | 'gloria';
export type FamilyWish = 'casa' | 'soldi' | 'gioco';

/** Character of a player: never stored, it depends only on the world's seed and the player (see personalityOf). */
export interface Personality {
  priority: Priority;
  /** 1-99. */
  ambition: number;
  loyalty: number;
  temper: number;
  family: { influence: number; wish: FamilyWish };
  /** Italians: part of the country they come from. */
  homeZone?: 'N' | 'C' | 'S';
}

export type PromiseKind = 'squadra' | 'minutaggio' | 'categoria' | 'stipendio' | 'professionista';

/** Something the agent told a client he would do. */
export interface ClientPromise {
  kind: PromiseKind;
  madeWeek: number;
  dueWeek: number;
  /** Club, league level and salary when it was made. */
  teamId: number | null;
  level: number;
  salary: number;
  /** Matches of his club, and those he started, since then. */
  matches: number;
  starts: number;
}

export type AgentEventKind = 'panchina' | 'infortunio' | 'vuoleAndare' | 'famiglia' | 'personale' | 'scandalo' | 'crisi' | 'rivale';

export type SocialStyle = 'riservato' | 'normale' | 'provocatorio';
export type InterviewTone = 'elogio' | 'ambizione' | 'difesa';

// --- Sponsors ----------------------------------------------------------------

export type SponsorKind = 'tecnico' | 'commerciale';

export interface SponsorOffer {
  id: number;
  playerId: number;
  brand: string;
  kind: SponsorKind;
  /** Paid to the player every season. */
  yearly: number;
  years: number;
  /** Absolute week in which it expires. */
  expiresWeek: number;
  /** The agent has already asked for more. */
  asked?: boolean;
}

export interface ClientSponsor {
  id: number;
  playerId: number;
  brand: string;
  kind: SponsorKind;
  yearly: number;
  /** Agent's share. */
  share: number;
  expiresSeason: number;
}

// --- Rivals and federation -----------------------------------------------------

export type RivalStyle = 'squalo' | 'paterno' | 'affarista' | 'mediatico' | 'talenti';

export interface Rival {
  /** Also the `agentId` of his clients. */
  id: number;
  name: string;
  /** Name of his agency. */
  agency: string;
  /** Country where he works (null = everywhere). */
  country: string | null;
  style: RivalStyle;
  reputation: number;
  /** -100 to 100: what he thinks of the user. */
  relation: number;
  /** Clients taken from the user, and lost to him. */
  taken: number;
  lost: number;
  /** Truce: neither approaches the other's clients until this absolute week. */
  pactUntil?: number;
  /** Absolute week from which a truce can be proposed again. */
  pactFrom?: number;
}

export interface Discipline {
  points: number;
  /** Absolute week in which the suspension ends (0 = none). */
  suspendedUntil: number;
  appealed?: boolean;
  log: { season: number; week: number; text: string; points: number }[];
}

/** Something about a client that waits for the agent's decision. */
export interface AgentEvent {
  id: number;
  kind: AgentEventKind;
  playerId: number;
  week: number;
  expiresWeek: number;
  /** Rival who wants the client. */
  rivalId?: number;
}

export type DirectorStyle = 'cordiale' | 'duro' | 'calcolatore' | 'impulsivo';

/** What a club's sporting director remembers of the agent. */
export interface ClubRelation {
  /** -100 to 100. */
  score: number;
  /** Bluffs he uncovered. */
  bluffs: number;
  notes: { season: number; week: number; text: string }[];
}

/** What a coach thinks of the agent: it follows him from club to club. */
export interface CoachRelation {
  /** -100 to 100. */
  score: number;
  /** Club he worked for when last seen. */
  clubId: number | null;
  notes: { season: number; week: number; text: string }[];
}

export type ContactKind = 'ds' | 'mister';
export type ContactAction = 'chiama' | 'pranzo' | 'chiarisci' | 'esigenze' | 'proposta' | 'giovani' | 'spazio';

export type FinanceCategory = 'contacts' | 'commission' | 'agentFee' | 'transferFee' | 'living' | 'travel' | 'support' | 'scouting' | 'training' | 'office' | 'staff' | 'licence' | 'tax' | 'loan' | 'sponsor' | 'legal' | 'indemnity';

export interface FinanceEntry {
  season: number;
  week: number;
  category: FinanceCategory;
  /** Positive = income, negative = expense. */
  amount: number;
  text: string;
  playerId?: number;
}

export type MessageKind = 'offer' | 'client' | 'mandate' | 'money' | 'info';

export interface AgentMessage {
  id: number;
  season: number;
  week: number;
  kind: MessageKind;
  title: string;
  text: string;
  read: boolean;
  playerId?: number;
  /** Players to list under the text, each with a link. */
  playerIds?: number[];
  teamId?: number;
  offerId?: number;
  eventId?: number;
}

export type StaffRole = 'scout' | 'avvocato' | 'stampa' | 'preparatore' | 'mental' | 'commercialista';
export const STAFF_ROLES: readonly StaffRole[] = ['scout', 'avvocato', 'stampa', 'preparatore', 'mental', 'commercialista'];

export interface StaffMember {
  id: string;
  role: StaffRole;
  name: string;
  /** 1-100. */
  skill: number;
  /** Weekly pay. */
  salary: number;
  /** Scouts: country they work in. */
  country?: string;
}

export type SeasonGoalKind = 'contratti' | 'assistiti' | 'incassi' | 'osservati' | 'reputazione' | 'sponsor';
export type MilestoneId =
  | 'primoContratto'
  | 'cinqueAssistiti'
  | 'primoSponsor'
  | 'battiRivale'
  | 'licenzaNazionale'
  | 'primoUfficio'
  | 'conto100k'
  | 'massimaSerie'
  | 'nazionale'
  | 'internazionale'
  | 'conto1m'
  | 'superAgente';

export interface SeasonGoal {
  kind: SeasonGoalKind;
  target: number;
  /** Value of the counter when the goal was set (for "this season" goals). */
  start: number;
  done: boolean;
}

/** Steps of the guide of the first weeks. */
export type TutorialStep = 'assistito' | 'club' | 'offerta' | 'contratto' | 'conti' | 'crescere';

export interface AgentState {
  firstName: string;
  lastName: string;
  birthYear: number;
  regionId: string;
  /** Country and city of the first office. */
  country: string;
  city: string;
  /** Name of the agency. */
  agency: string;
  background: AgentBackground;
  /** 1-100. */
  skills: Record<AgentSkillKey, number>;
  /** 0-100, overall and by country. */
  reputation: number;
  countryReputation: Record<string, number>;
  cash: number;
  /** Actions done this week, by kind (LIMITS; requests also by offer): emptied every week. */
  done: Record<string, number>;
  mandates: Mandate[];
  deals: CommissionDeal[];
  offers: ContractOffer[];
  /** Clients being offered to clubs: answers arrive with the next week. */
  searches: number[];
  /** Same, for a loan. */
  loanSearches: number[];
  /** Clients in the news: more clubs answer next week. */
  buzz: number[];
  /** Situations of the clients waiting for a decision. */
  events: AgentEvent[];
  /** What the directors remember, by club (only clubs that dealt with the agent). */
  relations: Record<number, ClubRelation>;
  coachRelations: Record<number, CoachRelation>;
  /** Mandates being negotiated. */
  talks: MandateTalk[];
  /** Absolute week from which each person can be called again ("ds:12:cortesia"). */
  contacts: Record<string, number>;
  /** Clients a coach agreed to play more, until an absolute week (they have `favoured` set). */
  favours: { playerId: number; coachId: number; until: number }[];
  /** How many times each club changed its director (missing = never). */
  directorChanges: Record<number, number>;
  /** Shares of future sales agreed with the clubs. */
  sellOns: { playerId: number; clubId: number; share: number }[];
  /** Players who said no: absolute week from which they can be approached again. */
  refusals: Record<number, number>;
  /** Practice towards the next point of each skill. */
  practice: Partial<Record<AgentSkillKey, number>>;
  /** Absolute week from which a new course can be taken, or the licence exam repeated. */
  courseFrom: number;
  examFrom: number;
  /** What the agent has seen of each player: observations, and the absolute week of the last one. */
  seen: Record<number, { n: number; w: number }>;
  /** Matches to be watched this week (fixture ids). */
  watching: number[];
  /** Absolute week of the last youth tournament attended. */
  lastTournament?: number;
  /** Observations made in the career. */
  observed: number;
  /** Indexes of LICENCES and OFFICES. */
  licence: number;
  office: number;
  staff: StaffMember[];
  goals: SeasonGoal[];
  milestones: MilestoneId[];
  loan: { left: number; weekly: number } | null;
  /** Weeks in a row with the account in the red. */
  redWeeks: number;
  /** Set when the agency has gone bankrupt: the career is over. */
  over?: { season: number; week: number };
  sponsorOffers: SponsorOffer[];
  sponsors: ClientSponsor[];
  /** Sponsorships signed in the career. */
  sponsored: number;
  /** Clients for whom sponsors are being looked for: answers arrive with the next week. */
  sponsorSearches: number[];
  rivals: Rival[];
  discipline: Discipline;
  /** Guide: explanations already read, and whether the user has hidden it. */
  tutorial: { read: TutorialStep[]; hidden: boolean };
  /** Contracts signed in the career. */
  signed: number;
  messages: AgentMessage[];
  /** Account movements of the current and previous season. */
  ledger: FinanceEntry[];
  /** Cash at the end of each week (most recent last). */
  cashHistory: { season: number; week: number; cash: number }[];
  nextId: number;
}
