/**
 * BALANCING PARAMETERS
 *
 * Every number that tunes the game lives here, grouped by subsystem. The engine
 * reads these values instead of using magic numbers, so the game can be
 * rebalanced by editing this file only. After changing match parameters, run
 * `npm test`: the statistical test checks that results stay realistic.
 */

import type { AgentBackground, AgentSkillKey, AttributeKey, CoachStyle, ContactAction, FamilyWish, FormationId, InterviewTone, MilestoneId, Position, Priority, PromiseKind, RivalStyle, Role, SeasonGoalKind, SocialStyle, SponsorKind, SquadRole, StaffRole } from './types';

// ---------------------------------------------------------------------------
// League and world generation
// ---------------------------------------------------------------------------

export const LEAGUE = {
  /** First season of a new game. */
  startSeason: 2027,
};

export const GENERATION = {
  /**
   * Squad template: how many players per role. Each count can randomly vary by
   * the matching amount in `rosterVariation` (never for goalkeepers), keeping
   * squads within 24-28 players, like real clubs (deep enough to sell).
   */
  rosterTemplate: { POR: 3, DIF: 9, CEN: 9, ATT: 5 } as Record<Role, number>,
  rosterVariation: { POR: 0, DIF: 1, CEN: 1, ATT: 1 } as Record<Role, number>,
  minRoster: 24,
  maxRoster: 28,
  /**
   * Typical number of starters per role (used only to decide which generated
   * players are "first team" and which are depth).
   */
  startersPerRole: { POR: 1, DIF: 4, CEN: 4, ATT: 2 } as Record<Role, number>,
  /** Average OVR of starters for the weakest and the strongest team. */
  teamStrengthMin: 63,
  teamStrengthMax: 77,
  /** Spread (standard deviation) of individual OVR around the team level. */
  playerOvrSd: 3.5,
  /** OVR drop for depth players compared to starters: random in [min, max]. */
  depthPenaltyMin: 3,
  depthPenaltyMax: 10,
  /** Each squad includes this many teenage prospects (low OVR, high potential). */
  prospectsPerTeam: 2,
  prospectAgeMin: 16,
  prospectAgeMax: 19,
  /** Age range and peak of the age distribution of regular players. */
  ageMin: 18,
  ageMax: 36,
  agePeak: 26,
  ageSd: 4.2,
  /** Standard deviation of each attribute around the player's level. */
  attributeSd: 5,
  /** Age at which players have usually reached their potential. */
  peakAge: 27,
  /**
   * Extra potential (OVR points) for each year a player is younger than
   * `peakAge`, on average; actual growth is random around it.
   */
  potentialPerYear: 1.3,
  potentialSd: 5,
  /** Contracts last between 1 and this many seasons. */
  maxContractYears: 5,
  /** Free agents created with the world for each league, at that league's level. */
  freeAgentsPerLeague: 8,
  /** Free agents are about this many OVR points below the weakest team. */
  freeAgentOvrGap: 4,
  /** Reputation (0-100) of the weakest and strongest team. */
  reputationMin: 40,
  reputationMax: 92,
  /**
   * Club tiers (see generator/team.ts): position of the team between
   * teamStrengthMin (0) and teamStrengthMax (1), and its reputation.
   */
  tierStrength: { 1: 0.92, 2: 0.66, 3: 0.4, 4: 0.12 } as Record<number, number>,
  tierReputation: { 1: 90, 2: 78, 3: 64, 4: 52 } as Record<number, number>,
  /** Random spread around the tier values (strength fraction, reputation points). */
  tierStrengthSd: 0.07,
  tierReputationSd: 3,
};

// ---------------------------------------------------------------------------
// Ratings
// ---------------------------------------------------------------------------

/**
 * OVR weights per playing position: OVR = sum(attribute * weight). Each row
 * sums to 1. The same attributes count differently in each position, so a
 * player's rating changes with the slot he plays in: a quick crosser is a
 * better full back or winger than centre back, a strong header of the ball
 * a better centre back or centre forward.
 */
export const POSITION_WEIGHTS: Record<Position, Partial<Record<AttributeKey, number>>> = {
  GK: { reflexes: 0.3, diving: 0.25, handling: 0.2, positioning: 0.1, passing: 0.05, composure: 0.05, strength: 0.05 },
  CB: { tackling: 0.22, marking: 0.22, positioning: 0.14, strength: 0.13, heading: 0.12, pace: 0.06, passing: 0.06, composure: 0.05 },
  LB: { tackling: 0.16, marking: 0.13, pace: 0.16, stamina: 0.1, crossing: 0.12, positioning: 0.1, passing: 0.09, dribbling: 0.06, strength: 0.04, composure: 0.04 },
  RB: { tackling: 0.16, marking: 0.13, pace: 0.16, stamina: 0.1, crossing: 0.12, positioning: 0.1, passing: 0.09, dribbling: 0.06, strength: 0.04, composure: 0.04 },
  DM: { tackling: 0.18, positioning: 0.15, passing: 0.16, marking: 0.1, stamina: 0.1, strength: 0.08, ballControl: 0.08, vision: 0.07, composure: 0.08 },
  CM: { passing: 0.2, vision: 0.14, ballControl: 0.13, stamina: 0.1, tackling: 0.08, dribbling: 0.08, positioning: 0.06, longShots: 0.07, composure: 0.07, pace: 0.04, strength: 0.03 },
  AM: { vision: 0.18, passing: 0.17, dribbling: 0.15, ballControl: 0.14, longShots: 0.1, finishing: 0.1, composure: 0.08, pace: 0.05, crossing: 0.03 },
  LW: { pace: 0.19, dribbling: 0.18, crossing: 0.15, ballControl: 0.12, finishing: 0.1, passing: 0.08, vision: 0.05, composure: 0.05, stamina: 0.05, longShots: 0.03 },
  RW: { pace: 0.19, dribbling: 0.18, crossing: 0.15, ballControl: 0.12, finishing: 0.1, passing: 0.08, vision: 0.05, composure: 0.05, stamina: 0.05, longShots: 0.03 },
  ST: { finishing: 0.27, composure: 0.12, heading: 0.11, ballControl: 0.1, pace: 0.1, strength: 0.1, dribbling: 0.08, longShots: 0.06, passing: 0.06 },
};

const GK_SKILLS_OUTFIELD = { diving: -55, handling: -55, reflexes: -55 };

/**
 * Attribute profile per role: offset of each attribute from the player's
 * general level when generating him. Goalkeepers have very low outfield
 * skills; outfield players have very low goalkeeping skills.
 */
export const ROLE_PROFILES: Record<Role, Record<AttributeKey, number>> = {
  POR: {
    pace: -20, stamina: -15, strength: -5, finishing: -45, longShots: -40, heading: -30, passing: -15, vision: -20, crossing: -35,
    dribbling: -35, ballControl: -25, tackling: -35, marking: -35, positioning: 2, composure: 0, diving: 4, handling: 3, reflexes: 4,
  },
  DIF: {
    pace: -2, stamina: 0, strength: 4, finishing: -25, longShots: -18, heading: 4, passing: -6, vision: -12, crossing: -10,
    dribbling: -12, ballControl: -8, tackling: 7, marking: 7, positioning: 5, composure: -2, ...GK_SKILLS_OUTFIELD,
  },
  CEN: {
    pace: -4, stamina: 3, strength: -6, finishing: -10, longShots: 0, heading: -12, passing: 6, vision: 4, crossing: -2,
    dribbling: 0, ballControl: 4, tackling: -5, marking: -10, positioning: -2, composure: 0, ...GK_SKILLS_OUTFIELD,
  },
  ATT: {
    pace: 3, stamina: -4, strength: -4, finishing: 6, longShots: -2, heading: -2, passing: -6, vision: -6, crossing: -8,
    dribbling: 2, ballControl: 2, tackling: -32, marking: -36, positioning: -20, composure: 2, ...GK_SKILLS_OUTFIELD,
  },
};

/**
 * Extra attribute offsets of each position on top of its role profile, used
 * when generating players: full backs and wingers are quicker and cross more,
 * centre backs win headers, defensive midfielders tackle, attacking
 * midfielders see the pass and shoot from distance, centre forwards finish.
 */
export const POSITION_TWEAKS: Record<Position, Partial<Record<AttributeKey, number>>> = {
  GK: {},
  CB: { heading: 4, strength: 4, marking: 2, pace: -4, crossing: -8, dribbling: -4, stamina: -2 },
  LB: { pace: 6, stamina: 5, crossing: 10, dribbling: 4, heading: -6, strength: -5, marking: -3 },
  RB: { pace: 6, stamina: 5, crossing: 10, dribbling: 4, heading: -6, strength: -5, marking: -3 },
  DM: { tackling: 10, marking: 10, positioning: 8, strength: 5, dribbling: -5, finishing: -6, longShots: -3 },
  CM: { stamina: 2 },
  AM: { vision: 6, dribbling: 6, finishing: 8, longShots: 6, ballControl: 3, tackling: -8, marking: -6, strength: -4 },
  LW: { pace: 7, dribbling: 5, crossing: 12, heading: -8, strength: -6, finishing: -3 },
  RW: { pace: 7, dribbling: 5, crossing: 12, heading: -8, strength: -6, finishing: -3 },
  ST: { finishing: 3, heading: 6, strength: 6, crossing: -6, dribbling: -2 },
};

/** Share of each position within its role, for generated squads and new players. */
export const POSITION_SHARE: Record<Position, number> = {
  GK: 1,
  CB: 0.45, LB: 0.275, RB: 0.275,
  DM: 0.3, CM: 0.4, AM: 0.3,
  ST: 0.4, LW: 0.3, RW: 0.3,
};

/** Chance that a generated player can also play each closely related position. */
export const ALT_POSITION_CHANCE = 0.35;

// ---------------------------------------------------------------------------
// Economy
// ---------------------------------------------------------------------------

export const ECONOMY = {
  /** Market value of a 60-OVR player in his prime. */
  valueAt60: 600_000,
  /** Value grows by this factor per OVR point (exponential). */
  valueGrowthPerPoint: 0.15,
  /** Multiplier on value by age bracket (upper bound inclusive). */
  valueAgeFactors: [
    { maxAge: 20, factor: 1.25 },
    { maxAge: 23, factor: 1.15 },
    { maxAge: 27, factor: 1.0 },
    { maxAge: 29, factor: 0.85 },
    { maxAge: 31, factor: 0.6 },
    { maxAge: 33, factor: 0.35 },
    { maxAge: 99, factor: 0.18 },
  ],
  /** Extra value for each point of potential above current OVR (young players). */
  valuePotentialPerPoint: 0.06,
  minValue: 25_000,
  /** Yearly salary of a 60-OVR player. */
  salaryAt60: 270_000,
  salaryGrowthPerPoint: 0.13,
  /** Minimum wage (× league wage factor), blended in smoothly so that lower divisions still pay by level. */
  minSalary: 100_000,
  /** Older players ask for a bit more relative to their level. */
  salaryVeteranBonus: 0.15,
  /**
   * League economy (LeagueDef.econ, 1 = Serie A) applied to wages and values
   * with a softer curve: factor = econ ^ exponent. A Premier club pays wages
   * ×1.67 of a Serie A club for the same player, a Serie C club ×0.18.
   */
  wageEconExponent: 0.8,
  valueEconExponent: 0.6,
  /** Ticket prices follow the league economy even more softly. */
  ticketEconExponent: 0.45,
  /** Floor for yearly salaries in the poorest leagues. */
  absoluteMinSalary: 2_500,
};

// ---------------------------------------------------------------------------
// Lineups and role fit
// ---------------------------------------------------------------------------

/**
 * Multiplier on a player's rating when he plays in a slot of another position
 * (row = natural position, column = slot position): the out-of-position
 * penalty, applied on top of the OVR his attributes give in the slot's
 * position. Close positions (the two full backs, the two wingers, the three
 * midfield positions) cost little; a centre back up front costs a lot.
 * Positions a player has learned (altPositions) count as ALT_POSITION_FIT.
 */
export const POSITION_FIT: Record<Position, Record<Position, number>> = {
  GK: { GK: 1, LB: 0.6, CB: 0.6, RB: 0.6, DM: 0.6, CM: 0.6, AM: 0.6, LW: 0.6, RW: 0.6, ST: 0.6 },
  LB: { GK: 0.5, LB: 1, CB: 0.86, RB: 0.92, DM: 0.82, CM: 0.8, AM: 0.78, LW: 0.9, RW: 0.84, ST: 0.76 },
  CB: { GK: 0.5, LB: 0.86, CB: 1, RB: 0.86, DM: 0.88, CM: 0.8, AM: 0.72, LW: 0.72, RW: 0.72, ST: 0.78 },
  RB: { GK: 0.5, LB: 0.92, CB: 0.86, RB: 1, DM: 0.82, CM: 0.8, AM: 0.78, LW: 0.84, RW: 0.9, ST: 0.76 },
  DM: { GK: 0.5, LB: 0.82, CB: 0.9, RB: 0.82, DM: 1, CM: 0.95, AM: 0.86, LW: 0.78, RW: 0.78, ST: 0.76 },
  CM: { GK: 0.5, LB: 0.82, CB: 0.82, RB: 0.82, DM: 0.94, CM: 1, AM: 0.94, LW: 0.86, RW: 0.86, ST: 0.82 },
  AM: { GK: 0.5, LB: 0.76, CB: 0.72, RB: 0.76, DM: 0.84, CM: 0.93, AM: 1, LW: 0.9, RW: 0.9, ST: 0.9 },
  LW: { GK: 0.5, LB: 0.86, CB: 0.7, RB: 0.8, DM: 0.76, CM: 0.84, AM: 0.9, LW: 1, RW: 0.93, ST: 0.88 },
  RW: { GK: 0.5, LB: 0.8, CB: 0.7, RB: 0.86, DM: 0.76, CM: 0.84, AM: 0.9, LW: 0.93, RW: 1, ST: 0.88 },
  ST: { GK: 0.5, LB: 0.74, CB: 0.76, RB: 0.74, DM: 0.74, CM: 0.82, AM: 0.9, LW: 0.87, RW: 0.87, ST: 1 },
};

/** Fit in a position the player has learned (see Player.altPositions). */
export const ALT_POSITION_FIT = 0.97;

export const LINEUP = {
  /** CPU clubs: bonus (sum of ratings) for their favourite formations among near-equal ones. */
  formationTaste: 4,
  /** Number of substitutes on the bench. */
  benchSize: 9,
  /**
   * Rating multiplier from fitness: factor = 1 - fitnessImpact * (100 - fitness) / 100.
   * With 0.35, a player at 70 fitness plays at ~90% of his level.
   */
  fitnessImpact: 0.35,
  /**
   * Bonus (as a fraction of rating) for players who started the previous
   * match: keeps a stable first XI instead of flipping between near-equal
   * players. 0.02 = 2%.
   */
  continuityBonus: 0.02,
  /** Bonus for players whose contract promises a place above the natural one: it helps, it does not guarantee. */
  /** Bonus for players the coach agreed to play more. */
  favoured: 0.06,
  promisedRole: { titolare: 0.12, rotazione: 0.05, riserva: 0 } as Record<SquadRole, number>,
};

// ---------------------------------------------------------------------------
// Match simulation
// ---------------------------------------------------------------------------

/**
 * Contribution of each slot role to the three team "units" (attack, midfield,
 * defense). Each unit is a weighted average of the players' skills, so these
 * weights decide WHO matters for a unit, not how strong the unit is.
 */
export const UNIT_WEIGHTS: Record<Exclude<Role, 'POR'>, { attack: number; midfield: number; defense: number }> = {
  ATT: { attack: 1.0, midfield: 0.3, defense: 0.1 },
  CEN: { attack: 0.3, midfield: 0.8, defense: 0.3 },
  DIF: { attack: 0.1, midfield: 0.3, defense: 1.0 },
};

/**
 * Style modifiers per formation (see formationStyle in formations.ts), relative
 * to 4-4-2. Keep them small: a 1% change is ~0.7 rating points (see chanceScale).
 */
export const FORMATION_STYLE_COEF = {
  /** Attack bonus per extra forward (half for each advanced midfielder). */
  attackPerForward: 0.006,
  /** Defence bonus per extra defender (half for each holding midfielder). */
  defensePerDefender: 0.006,
  /** Each extra forward weakens the defence, each extra defender the attack. */
  crossPenalty: 0.003,
  /** Midfield (possession) bonus per extra midfielder. */
  midfieldPerPlayer: 0.004,
};

export const MATCH = {
  /** Minutes per half, plus random added time (min-max) at the end of each half. */
  halfLength: 45,
  addedTimeFirstHalf: [0, 3] as [number, number],
  addedTimeSecondHalf: [2, 6] as [number, number],

  // --- Possession -----------------------------------------------------------
  /** Midfield difference that turns a 50/50 split into ~62/38. Larger = flatter. */
  possessionScale: 20,
  /** Home team midfield bonus (rating points) for possession. */
  homeMidfieldBonus: 1.0,

  // --- Chances --------------------------------------------------------------
  /**
   * Base probability that a team creates a shot in one minute, for equal
   * teams with 50% possession (~0.14 = 12.6 shots per 90').
   */
  baseShotPerMinute: 0.137,
  /** How much possession share affects shot creation (0 = not at all). */
  possessionWeight: 0.6,
  /**
   * Chance multiplier from attack-minus-defense difference d:
   *   m(d) = 2 / (1 + exp(-d / chanceScale))   (m(0) = 1, between 0 and 2).
   * Since m(d) + m(-d) = 2, a mismatch moves chances from one team to the
   * other without inflating the total. With 20, an 18-point gap gives the
   * stronger side ~2.5x the chances of the weaker one.
   */
  chanceScale: 20,
  /** Multiplier on home chances and its inverse on away chances. */
  homeAdvantage: 1.08,
  /** Trailing teams push: chance multiplier per goal of deficit (2nd half). */
  trailingPush: 0.01,

  // --- Shots ----------------------------------------------------------------
  /** Share of chances that become a penalty. */
  penaltyShare: 0.013,
  penaltyConversion: 0.77,
  /** Share of chances that end in an own goal. */
  ownGoalShare: 0.004,
  /** Probability that a shot is blocked by a defender. */
  blockedBase: 0.24,
  /** Probability on target when the shooter's shooting equals the opponent's defense; ± per point. */
  onTargetBase: 0.43,
  onTargetPerPoint: 0.0025,
  /** Probability that an on-target shot beats an equal goalkeeper. */
  goalBase: 0.31,
  /** Shooting-minus-goalkeeper difference that multiplies goal odds by e. */
  goalScale: 120,
  /**
   * Shot-taking weight by slot position (multiplied by the player's shooting):
   * the centre forward shoots most, wingers and attacking midfielders often,
   * full backs and centre backs rarely.
   */
  shooterWeight: { GK: 0, CB: 0.5, LB: 0.6, RB: 0.6, DM: 0.9, CM: 1.6, AM: 2.5, LW: 2.7, RW: 2.7, ST: 2.7 } as Record<Position, number>,
  /**
   * Exponent of (shooting / 60) in the shot-taker choice: higher means the
   * best finisher takes more of the shots. Kept moderate so that a lone
   * centre forward does not take more than ~40% of his team's shots.
   */
  shooterSkillPower: 1.5,
  /** Assist weight by slot position (multiplied by the player's passing): playmakers and wide players. */
  assistWeight: { GK: 0.05, CB: 0.4, LB: 1.1, RB: 1.1, DM: 1.4, CM: 2.2, AM: 2.6, LW: 2.2, RW: 2.2, ST: 1.4 } as Record<Position, number>,
  /** Share of goals with an assist. */
  assistShare: 0.75,

  // --- Discipline -----------------------------------------------------------
  /** Yellow cards per team per match (average). */
  yellowsPerTeam: 1.9,
  /** Straight red cards per team per match (average). */
  redsPerTeam: 0.03,
  /** Card weight by slot role. */
  cardWeight: { POR: 0.2, DIF: 1.6, CEN: 1.2, ATT: 0.7 } as Record<Role, number>,
  /** Yellow cards that trigger a one-match ban, and red card ban length. */
  yellowsForBan: 5,
  redBanMatches: [1, 2] as [number, number],

  // --- Injuries and substitutions ------------------------------------------
  /** Probability per player per 90 minutes of an in-match injury. */
  injuryPer90: 0.012,
  maxSubs: 5,
  /** Planned (tactical/fatigue) substitutions happen in this minute range. */
  subMinuteRange: [55, 85] as [number, number],
  /** Number of planned subs: random in this range. */
  plannedSubs: [2, 4] as [number, number],

  // --- In-match fatigue -----------------------------------------------------
  /** Energy lost per minute by a player with 50 physical (less if fitter). */
  energyDrainPerMinute: 0.1,
};

/** Injury types and duration ranges (matches missed). */
export const INJURIES: { type: string; weight: number; min: number; max: number }[] = [
  { type: 'Contusione', weight: 30, min: 1, max: 1 },
  { type: 'Affaticamento muscolare', weight: 22, min: 1, max: 2 },
  { type: 'Distorsione alla caviglia', weight: 18, min: 2, max: 4 },
  { type: 'Stiramento', weight: 15, min: 2, max: 5 },
  { type: 'Lesione muscolare', weight: 9, min: 4, max: 8 },
  { type: 'Infortunio al ginocchio', weight: 4, min: 6, max: 15 },
  { type: 'Frattura', weight: 2, min: 10, max: 25 },
];

// ---------------------------------------------------------------------------
// Fitness between matches
// ---------------------------------------------------------------------------

export const FATIGUE = {
  /**
   * Fitness lost by playing 90 minutes, for a player with 50 physical.
   * Scaled by minutes played; each physical point above 50 reduces it by
   * `physicalRelief` (a 90-physical player loses ~30% less).
   */
  matchCost: 17,
  physicalRelief: 0.0075,
  /** Goalkeepers tire much less (so they are not rotated like outfielders). */
  goalkeeperFactor: 0.3,
  /** Fitness recovered by every player at each round (rest between matches). */
  recoveryPerRound: 11,
  /** Fitness of injured players does not drop below this. */
  minFitness: 40,
};

// ---------------------------------------------------------------------------
// End of season: progression, retirements, youth
// ---------------------------------------------------------------------------

export const PROGRESSION = {
  /**
   * Share of the gap to potential closed in one season, by age (upper bound
   * inclusive). A 19-year-old 60 OVR with 80 potential grows ~5 points.
   */
  growthShare: [
    { maxAge: 21, share: 0.26 },
    { maxAge: 24, share: 0.22 },
    { maxAge: 27, share: 0.3 },
  ],
  /** Average yearly change after the peak, by age (upper bound inclusive). */
  decline: [
    { maxAge: 28, delta: 0 },
    { maxAge: 29, delta: -0.7 },
    { maxAge: 30, delta: -1.1 },
    { maxAge: 31, delta: -1.7 },
    { maxAge: 32, delta: -2.3 },
    { maxAge: 33, delta: -2.9 },
    { maxAge: 34, delta: -3.5 },
    { maxAge: 99, delta: -4.5 },
  ],
  /** Random part of the yearly change (standard deviation, OVR points). */
  noiseSd: 1.8,
  /** Random re-evaluation of young players' potential (standard deviation). */
  potentialDriftSd: 1.5,
  /** Ages up to which potential can still drift. */
  potentialDriftMaxAge: 23,
  /**
   * How the change is spread over attributes when declining: speed and
   * physique fall faster, technique slower.
   */
  declineAttributeFactor: {
    pace: 1.7, stamina: 1.5, strength: 1.1, finishing: 0.7, longShots: 0.6, heading: 0.8, passing: 0.5, vision: 0.3, crossing: 0.7,
    dribbling: 1.0, ballControl: 0.6, tackling: 0.9, marking: 0.6, positioning: 0.4, composure: 0.2, diving: 1.1, handling: 0.8, reflexes: 1.2,
  } as Partial<Record<AttributeKey, number>>,
  /** Random noise per attribute (standard deviation) in each yearly update. */
  attributeNoiseSd: 1.2,
};

export const RETIREMENT = {
  /** Probability of retiring at the end of the season, by age (upper bound inclusive). */
  byAge: [
    { maxAge: 31, p: 0 },
    { maxAge: 32, p: 0.04 },
    { maxAge: 33, p: 0.1 },
    { maxAge: 34, p: 0.25 },
    { maxAge: 35, p: 0.45 },
    { maxAge: 36, p: 0.65 },
    { maxAge: 37, p: 0.85 },
    { maxAge: 99, p: 1 },
  ],
  /** Extra probability for players without a club (aged 30+). */
  freeAgentBonus: 0.3,
  /** Free agents unsigned for over a season leave professional football with this probability. */
  idleFreeAgentExit: 0.6,
  /** Extra probability for weak veterans (aged 30+, OVR below this). */
  weakOvr: 58,
  weakBonus: 0.15,
};

export const YOUTH = {
  /** New academy players per team per season: random in [min, max], +1 at level 4-5. */
  perTeamMin: 1,
  perTeamMax: 2,
  ageMin: 15,
  ageMax: 17,
  /** Academy players at world creation. */
  initialSize: 5,
  /** Maximum academy squad size (the weakest prospects are released). */
  squadMax: 14,
  /** Academy players reaching this age must join the first team or leave. */
  graduationAge: 20,
  /**
   * Their OVR is around (level - gap), with this spread. The level mixes the
   * team's own level and the league average (weight below), so weak clubs
   * slowly catch up instead of sinking forever.
   */
  leagueLevelWeight: 0.5,
  ovrGap: 20,
  ovrSd: 4,
  /** Academy level effect on new players: OVR and potential per level above 1. */
  levelOvrBonus: 1,
  levelPotentialBonus: 1,
  /** Free agents kept available on the market after each off-season, per league. */
  freeAgentPoolPerLeague: 8,
};

/** In-season training of academy players. */
export const TRAINING = {
  /** Academy players train (develop a little) every this many rounds. */
  everyRounds: 4,
  /** Growth multiplier by academy level (index = level). */
  levelGrowth: [0, 0.85, 0.95, 1.05, 1.15, 1.25],
  /** Attribute emphasis of each focus (others get `otherFactor`). */
  focus: {
    bilanciato: [],
    tecnica: ['passing', 'vision', 'crossing', 'dribbling', 'ballControl'],
    tiro: ['finishing', 'longShots', 'heading', 'composure'],
    difesa: ['tackling', 'marking', 'positioning', 'heading'],
    fisico: ['pace', 'stamina', 'strength'],
    portiere: ['diving', 'handling', 'reflexes', 'positioning'],
  } as Record<string, AttributeKey[]>,
};


// ---------------------------------------------------------------------------
// Contracts, transfers, finances
// ---------------------------------------------------------------------------

export const CONTRACTS = {
  maxYears: 5,
  /**
   * CPU teams renew a player whose contract expires if he is among the best
   * `keepTopN` of the squad or young (≤ keepYoungAge); others leave with
   * probability `releaseChance`.
   */
  keepTopN: 18,
  keepYoungAge: 22,
  releaseChance: 0.75,
};

export const TRANSFERS = {
  /** Contracts signed within these matchdays count the current season as the first. */
  sameSeasonDays: 2,
  /** New contracts after a transfer last this many seasons. */
  contractYears: 3,
  /**
   * CPU clubs refuse to sell only below this squad size (a rare case): after
   * any sale or loan they sign a replacement, refilling up to cpuRefillTo.
   */
  cpuSaleFloor: 20,
  cpuRefillTo: 23,
  /** Minimum goalkeepers every squad keeps. */
  minGoalkeepers: 2,
  /** CPU teams only buy a player at least this much better than their weakest starter in the role. */
  cpuUpgradeMargin: 2,
};

/** Transfer market: windows, negotiations, CPU behaviour. */
export const MARKET = {
  /** The summer window stays open for the first matchdays of the season (global calendar). */
  summerTailRounds: 2,
  /** Winter window: open before playing these matchdays (inclusive, global calendar of 46 days). */
  winterFrom: 23,
  winterTo: 26,
  /** Market days in the off-season played automatically when the season ends. */
  offseasonAutoDays: 1,

  // --- What a club asks for its players ------------------------------------
  /** Multiplier on market value by the player's rank in his club (by OVR). */
  importance: [
    { maxRank: 5, factor: 1.6 },
    { maxRank: 11, factor: 1.35 },
    { maxRank: 18, factor: 1.1 },
    { maxRank: 99, factor: 0.9 },
  ],
  listedDiscount: 0.85,
  /** Contract ending this season: the club sells for less. */
  expiringDiscount: 0.6,
  /** Club with negative cash sells for less. */
  brokeDiscount: 0.85,
  /** Players ask more to join a less prestigious club: +1% salary per reputation point of difference. */
  reputationWageFactor: 0.01,

  // --- CPU behaviour --------------------------------------------------------
  /** Probability that a CPU club looks for a signing on a market day (in season / off-season). */
  cpuActivitySeason: 0.45,
  cpuActivityOffseason: 0.7,
  /** CPU clubs put on the transfer list players ranked below this in their squad (aged 24+). */
  cpuListFromRank: 20,
  /** CPU clubs never sell their best N players to another CPU club (protects weak teams). */
  cpuProtectedTop: 6,
  /** Extra interest in listed players (selection weight). */
  listedInterest: 2,

  /** CPU clubs lend only players ranked below this in their squad. */
  loanMinRank: 14,

};


/**
 * Club economy. "Size" = (reputation / 100)³: a reputation-90 club has size
 * 0.73, a reputation-50 club 0.125, so revenues follow the (steep) wage bills
 * of big and small clubs. Season amounts are spread over the rounds.
 */
export const FINANCE = {
  // --- Supporters and stadium ------------------------------------------------
  /** Supporter base = fansBase + fansPerSize × size. */
  fansBase: 30_000,
  fansPerSize: 600_000,
  /** Share of the supporter base that wants a ticket for a home game (at reference price, average form). */
  attendanceShare: 0.075,
  /** Initial stadium capacity = demand × this (big clubs often sell out). */
  initialCapacityRatio: 0.95,
  minCapacity: 12_000,
  maxCapacity: 80_000,
  /** Reference ticket price = base + perRep × reputation. */
  ticketPriceBase: 16,
  ticketPricePerRep: 0.26,
  /** Demand changes with (reference / price)^elasticity. */
  priceElasticity: 1.3,
  minTicketPrice: 5,
  /** Recent form (last 5 results) changes attendance and merchandising by up to ±this. */
  formEffect: 0.15,

  // --- Other income (per season) ---------------------------------------------
  /** TV rights and sponsors = tvBase + tvPerSize × size. */
  tvBase: 1_000_000,
  tvPerSize: 34_000_000,
  /** Merchandising = supporters × merchPerFan × (1 + merchLevelBonus × (level - 1)). */
  merchPerFan: 6,
  merchLevelBonus: 0.3,

  // --- Costs (per season) ----------------------------------------------------
  /** Stadium upkeep per seat. */
  maintenancePerSeat: 45,
  /** Youth academy running cost by level (index = level). */
  youthCost: [0, 600_000, 1_200_000, 2_000_000, 3_200_000, 4_800_000],

  // --- Investments -------------------------------------------------------------
  /** Seats added by one expansion, cost per seat; ready at the start of the next season. */
  expansionSeats: 5_000,
  seatCost: 1_600,
  /** Cost to reach each merchandising level (index = target level). */
  merchUpgradeCost: [0, 0, 2_500_000, 5_000_000, 9_000_000, 14_000_000],
  /** Cost to reach each youth academy level (index = target level). */
  youthUpgradeCost: [0, 0, 3_000_000, 6_000_000, 10_000_000, 16_000_000],

  // --- End of season -----------------------------------------------------------
  /** Prize money: champion gets the first value, last place the last (linear). */
  prizeFirst: 12_000_000,
  prizeLast: 1_000_000,
  /** Reputation change per table position above/below the expected one. */
  reputationPerPosition: 0.6,
  /** Each season reputation moves this share of the way back to the club's tier value. */
  reputationRegression: 0.12,
  /** Supporters grow/shrink by this share per position above/below expectations. */
  fanGrowthPerPosition: 0.01,
  championFanBonus: 0.05,
  /** The board allows yearly wages up to this share of the expected revenue. */
  wageBudgetShare: 0.95,
  /** Rich clubs may also spend this share of their cash on wages each season. */
  cashToWages: 0.15,
  /** CPU clubs over the wage budget by more than this factor release players. */
  cpuWageTolerance: 1.2,
  /** Initial cash = cashBase + cashPerSize × size. */
  cashBase: 4_000_000,
  cashPerSize: 26_000_000,

  // --- Season tickets ----------------------------------------------------------
  /** Reference season-ticket price = this many home-game tickets. */
  seasonTicketGames: 14,
  /** Most of the stadium that can be sold as season tickets. */
  seasonTicketMaxShare: 0.65,
  /** Share of the ticket demand buying a season ticket at the reference price. */
  seasonTicketShare: 0.45,
  seasonTicketElasticity: 1.6,

  // --- Sponsors ----------------------------------------------------------------
  /** Main sponsor money per season = sponsorPerSize × size × econ (+ base), with offers ±. */
  sponsorBase: 300_000,
  sponsorPerSize: 9_000_000,
  /** Offers made each summer to clubs without a running contract. */
  sponsorOffers: 3,

  // --- Bank loans ----------------------------------------------------------------
  /** Most a club can borrow = this share of its expected season revenue. */
  loanMaxShare: 0.5,
  /** Yearly interest rate, higher for clubs already in debt. */
  loanRate: 0.06,
  loanRateDebt: 0.11,
  /** Loans are repaid in this many seasons. */
  loanSeasons: 3,

  // --- Training centre -------------------------------------------------------------
  /** Running cost by level (index = level), scaled by the league economy. */
  trainingCost: [0, 500_000, 1_000_000, 1_800_000, 2_800_000, 4_200_000],
  trainingUpgradeCost: [0, 0, 2_500_000, 5_000_000, 8_000_000, 12_000_000],
  /** Extra fitness recovered per matchday and injury reduction per level above 1. */
  trainingRecoveryBonus: 0.8,
  trainingInjuryReduction: 0.07,

  // --- Relegation ----------------------------------------------------------------
  /** Relegated clubs keep this share of the TV money of the league they left, for one season. */
  parachuteShare: 0.45,
  /** Reputation change on promotion / relegation. */
  promotionReputation: 5,

  // --- CPU management ---------------------------------------------------------
  /** CPU clubs invest when their cash exceeds this many times the investment cost. */
  cpuInvestCashMultiple: 3,
  /** CPU clubs with more cash than this many seasons of revenue spend this share of the excess each summer. */
  cpuCashCap: 2,
  cpuCashSink: 0.35,
};


// ---------------------------------------------------------------------------
// European competitions
// ---------------------------------------------------------------------------

/**
 * Three continental club competitions on the real model (since 2024/25):
 * a 36-team league phase (8 matches against different opponents), places
 * 1-8 straight to the round of 16, 9-24 to a two-legged play-off, then
 * two-legged rounds up to a one-off final at a neutral venue.
 * Money is on the real UEFA scale divided by 5, like the rest of the game.
 */
export const EUROPE = {
  teams: 36,
  leaguePhaseMatches: 8,
  /** Global matchdays (x.5 = midweek) of each phase; knockouts list leg 1 and leg 2. */
  days: {
    lp: [3.5, 6.5, 9.5, 12.5, 16.5, 19.5, 22.5, 27.5],
    po: [29.5, 31.5],
    r16: [33.5, 35.5],
    qf: [37.5, 39.5],
    sf: [41.5, 43.5],
    f: [45.5],
  } as Record<string, number[]>,
  /** Places of each country's top flight, by competition (in table order: first places to the top competition). */
  allocation: {
    ucl: { en: 5, es: 5, it: 5, de: 5, fr: 4, pt: 3, nl: 3, tr: 2, gr: 2, hr: 2 },
    uel: { en: 4, es: 4, it: 4, de: 4, fr: 4, pt: 4, nl: 4, tr: 4, gr: 3, hr: 1 },
    uecl: { en: 3, es: 3, it: 3, de: 3, fr: 3, pt: 4, nl: 4, tr: 5, gr: 5, hr: 3 },
  } as Record<string, Record<string, number>>,
  /** Prize money per competition. */
  prizes: {
    ucl: { start: 3_700_000, win: 420_000, draw: 140_000, po: 200_000, r16: 2_200_000, qf: 2_500_000, sf: 3_000_000, f: 3_700_000, champion: 1_300_000, rankPool: 5_500_000 },
    uel: { start: 860_000, win: 90_000, draw: 30_000, po: 60_000, r16: 350_000, qf: 500_000, sf: 560_000, f: 920_000, champion: 800_000, rankPool: 1_300_000 },
    uecl: { start: 630_000, win: 80_000, draw: 27_000, po: 40_000, r16: 200_000, qf: 400_000, sf: 500_000, f: 600_000, champion: 400_000, rankPool: 700_000 },
  } as Record<string, Record<string, number>>,
  /** European nights: ticket price multiplier and extra demand. */
  ticketPriceFactor: 1.4,
  demandFactor: 1.25,
  /** Coefficient points (per season) for seeding: win, draw and stage bonuses. */
  coeffWin: 2,
  coeffDraw: 1,
  coeffStage: { lp: 0, po: 0, r16: 2, qf: 3, sf: 4, f: 5, w: 6 } as Record<string, number>,
  /** Penalty shoot-out: chance per kick. */
  penaltyScore: 0.76,
};

// ---------------------------------------------------------------------------
// Revenues (real model) and financial fair play
// ---------------------------------------------------------------------------

export const REVENUE = {
  /**
   * League TV pool split (Serie A model): equal share, merit (last season's
   * position, 5-season trend) and "history and audience" (supporters).
   */
  tvEqual: 0.35,
  tvMerit: 0.25,
  tvAudience: 0.4,
  /** Merit weights decrease linearly from the first to the last place; promoted clubs count as last. Audience = each club's own TV appeal (supporters, history). */
  /** Sponsors and merchandising grow with European exposure. */
  euroSponsorBonus: { ucl: 0.2, uel: 0.08, uecl: 0.04 } as Record<string, number>,
  /** Expected European income used by the board: share of the participation fee plus last season's European money. */
  euroBudgetShare: 0.8,
  /** Financial fair play: squad cost (wages) over operating revenue above this triggers a warning, a fine above `ffpFineRatio`. */
  ffpWarnRatio: 0.8,
  ffpFineRatio: 0.9,
  /** Fine = this share of the excess wages. */
  ffpFineShare: 0.25,
  /** User wage share (of expected revenue) the board accepts. */
  wageShareMin: 0.6,
  wageShareMax: 1.1,
};

// ---------------------------------------------------------------------------
// First-team training
// ---------------------------------------------------------------------------

export const TEAM_TRAINING = {
  /** Formation familiarity: gain per matchday for the formation in use, decay of the others, floor. */
  familiarityGain: 6,
  familiarityDecay: 1,
  familiarityFloor: 50,
  /** Default familiarity of a formation never used. */
  familiarityDefault: 55,
  /** Unit multiplier = 1 - familiarityPenalty × (100 - familiarity) / 100. */
  familiarityPenalty: 0.07,
};

// ---------------------------------------------------------------------------
// National teams
// ---------------------------------------------------------------------------

export const INTL = {
  /** Players per call-up. */
  squadSize: 23,
  /** International breaks: after these global matchdays (two matches each). */
  breaks: [6, 13, 30, 38],
  /** Strength when a nation has fewer players than needed: their places are filled at this OVR. */
  fillerOvr: 58,
  /** Fitness lost by called-up players at each break; injury chance per player. */
  breakFatigue: 8,
  breakInjury: 0.02,
  /** Poisson goal model: base goals, strength scale (OVR points), home advantage. */
  baseGoals: 1.25,
  strengthScale: 9,
  homeAdvantage: 0.2,
  /** Elo K factor (friendlies use half). */
  eloK: 30,
  /** Mid-season tournament (Africa Cup): matchdays during which called-up players are away. */
  winterAway: [23, 26],
  /** Players who played a summer tournament start the season at this fitness. */
  tiredFitness: 82,
};

// ---------------------------------------------------------------------------
// Coaches
// ---------------------------------------------------------------------------

export const COACH = {
  /** Matchdays between two full reviews of the formation. */
  formationReviewDays: 6,
  /** Overall rating: weights of the attributes. */
  ovrWeights: { tactics: 0.35, motivation: 0.2, fitness: 0.15, youth: 0.1, discipline: 0.1, adaptability: 0.1 },
  /** Generation: target overall = base + perRep × club reputation (± noise). */
  ovrBase: 38,
  ovrPerRep: 0.47,
  ovrNoise: 5,
  attrNoise: 9,
  ageRange: [36, 66] as [number, number],
  /** Free coaches kept on the market (share of the number of clubs, minimum). */
  freePoolShare: 0.3,
  freePoolMin: 20,
  /** Match effect: units × (1 + qualityImpact × (quality − 60)), quality = 0.7 tattica + 0.3 motivazione. */
  qualityImpact: 0.0012,
  /** Unit multipliers of each style at full suitability (strength = 0.4 + 0.6 × fit). */
  styles: {
    equilibrato: { attack: 1, midfield: 1, defense: 1 },
    offensivo: { attack: 1.04, midfield: 1, defense: 0.965 },
    difensivo: { attack: 0.965, midfield: 1, defense: 1.04 },
    possesso: { attack: 0.99, midfield: 1.04, defense: 0.99 },
    contropiede: { attack: 1.03, midfield: 0.97, defense: 1.015 },
    pressing: { attack: 1.015, midfield: 1.03, defense: 0.99 },
  } as Record<CoachStyle, { attack: number; midfield: number; defense: number }>,
  /** Attributes that make a squad suited to each style. */
  styleAttrs: {
    equilibrato: [],
    offensivo: ['finishing', 'dribbling', 'crossing', 'longShots'],
    difensivo: ['tackling', 'marking', 'positioning', 'strength'],
    possesso: ['passing', 'vision', 'ballControl', 'composure'],
    contropiede: ['pace', 'finishing', 'vision', 'stamina'],
    pressing: ['stamina', 'pace', 'tackling', 'strength'],
  } as Record<CoachStyle, AttributeKey[]>,
  /** Suitability of the balanced style (the others depend on the squad). */
  balancedFit: 0.55,
  /**
   * Fit = 0.5 + (style attributes − all attributes − offset) / spread, clamped
   * to 0-1. Offsets and spreads are calibrated on generated squads so that an
   * average squad suits every style about 0.5 (± 0.12).
   */
  styleNorm: {
    equilibrato: { offset: 0, spread: 1 },
    offensivo: { offset: -2.6, spread: 10.6 },
    difensivo: { offset: -2.1, spread: 13.8 },
    possesso: { offset: 2.2, spread: 6.8 },
    contropiede: { offset: 0.6, spread: 7.5 },
    pressing: { offset: 1.9, spread: 7 },
  } as Record<CoachStyle, { offset: number; spread: number }>,
  /** Bonus of the coach's own style when choosing the style to play (× (1 − adaptability)). */
  ownStyleBonus: 0.55,
  /** Extra fatigue of the pressing style. */
  pressingFatigue: 1.08,
  /** Bonus (sum of ratings) of the favourite formations, × (1 − adaptability × 0.8). */
  formationBonus: [36, 26, 18] as number[],
  /** Preparazione atletica: recovery per day and injury risk. */
  recoveryPerPoint: 0.05,
  injuryPerPoint: 0.006,
  /** Sviluppo giovani: growth multiplier of players up to youthMaxAge. */
  youthGrowthPerPoint: 0.008,
  youthMaxAge: 23,
  /** Disciplina: card multiplier. */
  cardsPerPoint: 0.008,
  /** Salary = salaryAt50 × e^(salaryPerRep × (reputation − 50)) × league wage factor. */
  salaryAt50: 150_000,
  salaryPerRep: 0.07,
  minSalary: 40_000,
  /** Clubs below the coach's reputation must pay more (per point of gap). */
  prestigeSalaryPerPoint: 0.02,
  /** A free coach joins clubs down to this many points below his reputation. */
  freeReputationGap: 22,
  /** An employed coach leaves only for a club at least this much bigger than his. */
  poachReputationGap: 5,
  /** Compensation to his club: share of his remaining contract. */
  compensationShare: 0.75,
  /** Severance paid to a sacked coach: share of his remaining contract. */
  severanceShare: 0.5,
  /** CPU sackings: from this league day, checked every few days. */
  sackFromDay: 8,
  sackEveryDays: 3,
  /** Sacking when the club is this share of the table below expectations… */
  sackGap: 0.3,
  /** …with this chance at each check. */
  sackChance: 0.25,
  /** Off-season: chance to sack after a disappointing season (gap ≥ sackGap). */
  summerSackChance: 0.6,
  /** Retirement. */
  retireFromAge: 64,
  retireChancePerYear: 0.08,
  /** Caretaker coaches. */
  interimOvr: 48,
  interimReputation: 25,
  /** Reputation change per season: × (expected − actual position) / size, plus trophies. */
  repPerTableShare: 12,
  repPerTrophy: 4,
  /** Common formations and how often coaches prefer them. */
  formationTaste: [
    ['4-3-3', 12], ['4-2-3-1', 12], ['3-5-2', 8], ['4-4-2', 9], ['3-4-2-1', 6], ['4-3-1-2', 5], ['3-4-3', 5],
    ['4-1-4-1', 4], ['5-3-2', 3], ['4-4-1-1', 3], ['3-4-1-2', 3], ['4-2-2-2', 2], ['5-4-1', 2], ['4-3-2-1', 2],
  ] as [FormationId, number][],
  styleTaste: { equilibrato: 3, offensivo: 2, difensivo: 2, possesso: 2, contropiede: 2, pressing: 2 } as Record<CoachStyle, number>,
};

// ---------------------------------------------------------------------------
// National cups
// ---------------------------------------------------------------------------

export const CUP = {
  /** Italian names of each country's cup. */
  names: {
    it: 'Coppa Italia',
    en: 'Coppa d’Inghilterra',
    fr: 'Coppa di Francia',
    de: 'Coppa di Germania',
    es: 'Coppa del Re',
    pt: 'Coppa di Portogallo',
    nl: 'Coppa d’Olanda',
    tr: 'Coppa di Turchia',
    gr: 'Coppa di Grecia',
    hr: 'Coppa di Croazia',
  } as Record<string, string>,
  /** Maximum number of clubs entering (the best by division and reputation). */
  maxEntrants: { it: 44, en: 64 } as Record<string, number>,
  defaultMaxEntrants: 64,
  /** Countries with two-legged semi-finals. */
  twoLeggedSemis: ['it', 'es', 'pt', 'gr', 'hr'],
  /** Countries where the lower-division club hosts single matches (elsewhere the better seed). */
  lowerHosts: ['en', 'de', 'es', 'fr', 'nl', 'tr'],
  /** Days of the rounds counted from the final (final, semis, quarters, …): free midweek slots. */
  days: [[44.5], [40.5], [32.5], [24.5], [17.5], [10.5], [4.5], [1.5]] as number[][],
  semiTwoLegs: [36.5, 40.5],
  /** Prize money (× economy of the country's top league) for reaching each round from the end, and for the winner. */
  prizes: [3_000_000, 1_500_000, 800_000, 400_000, 200_000, 100_000, 60_000, 40_000] as number[],
  winnerPrize: 5_000_000,
  /** Gate receipts: share of a league gate. */
  gateFactor: 0.6,
  /** Final at a neutral venue: each finalist's share of the gate (× econ). */
  finalGate: 1_500_000,
};

// ---------------------------------------------------------------------------
// The agent (the user)
// ---------------------------------------------------------------------------

/** Weeks of the agent's year before the first matchday (the summer market). Weeks + matchdays = 52. */
export const CALENDAR = { summerWeeks: 6, weeksPerYear: 52 };

export const AGENT = {
  ageMin: 21,
  ageMax: 60,
  /** Every background starts from these skills, cash and reputation, plus its own bonuses. */
  baseSkill: 20,
  agencyNameMax: 32,
  baseCash: 15_000,
  baseReputation: 2,
  backgrounds: {
    exCalciatore: { skills: { scouting: 25, charisma: 10, legal: -10, marketing: -5 }, cash: 0, reputation: 2 },
    avvocato: { skills: { legal: 30, negotiation: 10, scouting: -10, charisma: -5 }, cash: 3_000, reputation: 0 },
    commerciale: { skills: { negotiation: 20, marketing: 20, scouting: -10, legal: -5 }, cash: 2_000, reputation: 0 },
    giornalista: { skills: { network: 25, marketing: 10, charisma: 5, negotiation: -10, legal: -5 }, cash: 0, reputation: 1 },
  } as Record<AgentBackground, { skills: Partial<Record<AgentSkillKey, number>>; cash: number; reputation: number }>,
  /** Countries and cities where a career can start (Italian cities carry the zone of their clubs). */
  cities: {
    it: [['Milano', 'N'], ['Torino', 'N'], ['Verona', 'N'], ['Bologna', 'C'], ['Firenze', 'C'], ['Roma', 'C'], ['Napoli', 'S'], ['Bari', 'S'], ['Palermo', 'S']],
    en: [['Londra'], ['Manchester'], ['Birmingham'], ['Leeds']],
    fr: [['Parigi'], ['Lione'], ['Marsiglia'], ['Lilla']],
    de: [['Berlino'], ['Monaco di Baviera'], ['Colonia'], ['Amburgo']],
    es: [['Madrid'], ['Barcellona'], ['Siviglia'], ['Valencia']],
  } as Record<string, [string, ('N' | 'C' | 'S')?][]>,

  /**
   * Career levels by reputation: how strong a player the agent can approach,
   * how many clients he can follow, the most prestigious clubs that answer
   * his calls and whether he works abroad.
   */
  levels: [
    { id: 'esordiente', reputation: 0, maxOvr: 54, clients: 6, maxClubReputation: 34, abroad: false },
    { id: 'locale', reputation: 15, maxOvr: 60, clients: 8, maxClubReputation: 50, abroad: false },
    { id: 'nazionale', reputation: 35, maxOvr: 68, clients: 10, maxClubReputation: 72, abroad: true },
    { id: 'internazionale', reputation: 60, maxOvr: 77, clients: 13, maxClubReputation: 88, abroad: true },
    { id: 'super', reputation: 82, maxOvr: 99, clients: 16, maxClubReputation: 100, abroad: true },
  ],

  // --- Money ------------------------------------------------------------------
  /** Weekly cost of living, and cost of a trip to meet a player (abroad: multiplied). */
  livingPerWeek: 110,
  travelCost: 60,
  travelAbroadFactor: 6,

  // --- Mandates ---------------------------------------------------------------
  minAge: 16,
  adultAge: 18,
  commissionMin: 0.03,
  commissionMax: 0.1,
  commissionDefault: 0.06,
  mandateMaxYears: 3,
  /** Minors: one-season mandates, no commission. */
  minorMaxYears: 1,
  /** Chance that a player accepts the agent: base plus effects (per unit of each factor). */
  approach: {
    base: 0.42,
    perCharisma: 0.005,
    /** Agent's reputation above or below what a player of that level expects. */
    perReputation: 0.012,
    expectedReputation: { fromOvr: 46, perPoint: 2.3 },
    commissionReference: 0.06,
    perCommissionPoint: 0.07,
    perExtraYear: 0.07,
    sameZone: 0.08,
    /** Player without a club: he needs help. */
    free: 0.12,
    /** Minors: the family has to agree too (legal competence reassures it). */
    family: -0.25,
    perLegalFamily: 0.004,
    min: 0.03,
    max: 0.95,
    /** Weeks before a player who said no can be asked again. */
    cooldownWeeks: 12,
    /** After a no the agent can try again when the next transfer window opens, but never before these weeks. */
    refusalMinWeeks: 4,
  },
  trust: {
    start: 50,
    signed: 8,
    /** Refusing an offer the player likes. */
    refusedEnthusiast: -8,
    refusedFavourable: -3,
    weekWithoutClub: -1.5,
    contractLapsed: -12,
    /** Below this the player revokes the mandate. */
    revokeBelow: 10,
    /** Trust (plus charisma × factor) needed to renew the mandate; each extra point of commission costs trust. */
    renewNeeded: 45,
    renewCharisma: 0.2,
    renewPerCommissionPoint: 4,
  },
  /** Share of players already represented by somebody else, by OVR (upper bound inclusive); minors less. */
  represented: [
    { maxOvr: 48, p: 0.1 },
    { maxOvr: 54, p: 0.25 },
    { maxOvr: 60, p: 0.5 },
    { maxOvr: 66, p: 0.78 },
    { maxOvr: 99, p: 0.96 },
  ],
  representedMinorFactor: 0.3,
  /** Part of the players who reconsider their agent every summer. */
  representedTurnover: 0.3,

  // --- Offers -----------------------------------------------------------------
  offers: {
    lifetimeWeeks: 3,
    /** First salary offered and most the club would pay, as shares of the player's request. */
    first: [0.8, 0.98] as [number, number],
    ceiling: [1.0, 1.22] as [number, number],
    /** Extra ceiling per point of negotiation above the base skill. */
    ceilingPerNegotiation: 0.0025,
    patience: [1, 3] as [number, number],
    /** Negotiation points that give one more round of patience. */
    negotiationPerRound: 40,
    /** Share of the gap to its ceiling a club concedes when it answers a request. */
    concession: 0.5,
    /** Clubs found by a search: base plus network × factor. */
    searchBase: 1,
    searchPerNetwork: 0.03,
    /** Weekly chance that a club comes forward by itself for a client (window open or free agent). */
    spontaneous: 0.05,
    /** Weekly chance that his club proposes a renewal in the last season of the contract, from this week. */
    renewalFromWeek: 20,
    renewalChance: 0.12,
    /** Weight of clubs of the agent's zone and country when clubs answer. */
    sameZone: 3,
    sameCountry: 2,
    /** Young players are judged partly on their potential. */
    potentialWeight: 0.35,
    potentialMaxAge: 21,
  },
  /** Loans: how far below the best of his club a player must rank to be let go, or how young; agent's fee as a share of the salary. */
  loan: { minRank: 12, youngAge: 21, feeShare: 0.03 },
  /** Weeks a client stays put after joining a club. */
  settleWeeks: 60,
  /** Agent's share of a transfer fee, paid by the buying club. */
  transferFeeShare: 0.02,
  /** Reputation gained by signing a contract: scales with the club's reputation, less when the club is beneath the agent. */
  reputationGain: { base: 0.5, perClubPoint: 0.011, reach: 20, minFactor: 0.1, maxFactor: 1.3, country: 1.5, loanFactor: 0.4 },
  /** The better known the agent, the less each success adds: gains × scale × (1 − reputation / full). */
  reputationFade: { scale: 0.85, full: 108 },

  // --- Scouting estimates -----------------------------------------------------
  /** Half-width of the estimated range (current level, potential, single attribute) with scouting 0 and 100. */
  estimate: { ovr: [9, 2] as [number, number], potential: [15, 4] as [number, number], attribute: [12, 3] as [number, number] },

  /** Weeks of cash history and messages kept. */
  historyWeeks: 260,
  messagesKept: 200,
};

/** Guide of the first weeks: players suggested, how many are examined, clubs that must be interested in them, chance they may lose to the most willing one. */
export const TUTORIAL = { suggestions: 3, candidates: 40, minClubs: 3, chanceGap: 0.15 };

/** Saves: seasons of detailed statistics kept for players the user does not follow. */
export const PRUNING = { statSeasons: 2, moves: 12, snapshots: 12 };

/**
 * Talks between the agent and a club's sporting director. The club looks at
 * the yearly cost of the whole package: each round it accepts a little more,
 * up to a hidden limit.
 */
export const TALKS = {
  /** How much one-off and conditional items weigh on the yearly cost for the club. */
  bonusWeight: 0.6,
  sellOnWeight: 0.5,
  /** A clause as high as `clauseReference` × market value costs `clauseCost` × salary; lower ones more. */
  clauseCost: 0.06,
  clauseReference: 2,
  /** Highest cost factor of a clause, and lowest clause a club discusses (× market value). */
  clauseMaxFactor: 3,
  clauseMin: 1,
  /** Yearly cost for the club of a place in the squad above the one it had in mind, by steps (share of the salary). */
  roleCost: [0, 0.07, 0.2],
  sellOnMax: 0.1,
  /** Highest one-off payments, as shares of the yearly salary. */
  signingMax: 1,
  bonusMax: 0.5,
  agentFeeMax: 0.25,
  /** Terms of the first offer, as shares of the salary. */
  opening: { signing: [0, 0.08] as [number, number], bonus: [0, 0.08] as [number, number], agentFee: 0.02 },
  /** Part of the distance to its limit that a club accepts at once. */
  openingTolerance: 0.3,
  /** A request above limit × this costs two rounds of patience. */
  outrageous: 1.3,
  /** Share of what it would accept that a club puts in its counter-offer. */
  counterShare: 0.8,
  /** Appearances in the season needed for the bonus. */
  bonusAppearances: 20,
  /** Above this share of the salary the player may find out what the agent earns: chance per point above, and trust lost. */
  feeSuspicionFrom: 0.05,
  feeSuspicionPerPoint: 0.08,
  feeSuspicionTrust: -14,
  bluff: {
    base: 0.3,
    perNegotiation: 0.006,
    perCharisma: 0.003,
    perRelation: 0.002,
    /** For each bluff the director has already uncovered. */
    perCaught: -0.2,
    min: 0.05,
    max: 0.9,
    /** Effect on the club's limit when it works (or when the other clubs are real) and when it does not. */
    limitUp: 1.06,
    limitDown: 0.97,
    toleranceStep: 0.4,
  },
  auction: {
    /** How much a club goes above the best rival. */
    step: 1.04,
    /** Chance that a club that cannot keep up leaves. */
    dropOut: 0.35,
    /** Weekly chance that rival clubs raise by themselves. */
    spontaneous: 0.35,
  },
};

/** Sporting directors: character and memory. */
export const DIRECTORS = {
  /** Concession per round, extra patience, reaction to bluffs, by style. */
  styles: {
    cordiale: { weight: 3, concession: 0.55, patience: 1, bluff: 0.05, grudge: 0.7 },
    duro: { weight: 2, concession: 0.3, patience: 0, bluff: -0.05, grudge: 1.1 },
    calcolatore: { weight: 3, concession: 0.4, patience: 1, bluff: -0.18, grudge: 1 },
    impulsivo: { weight: 2, concession: 0.65, patience: -1, bluff: 0.12, grudge: 1.4 },
  },
  /** Changes of the relation (negative ones × the director's grudge). */
  memory: { signed: 6, accepted: 1, refused: -2, excessive: -7, bluffCaught: -15, ultimatum: -3, ultimatumLost: -6, auction: -2, rumour: -12, mediation: -2 },
  /** Effect of the relation (per point) on the club's limit and on the choice of the clubs that answer. */
  limitPerPoint: 0.0008,
  weightPerPoint: 0.008,
  /** Below this the club does not deal with the agent. */
  closedBelow: -50,
  /** Weekly return towards indifference. */
  weeklyDecay: 0.985,
  /** Chance that a club changes its director in the summer. */
  turnover: 0.12,
  notesKept: 6,
};

/** Negotiation of the mandates: effects are added to the chance of AGENT.approach. */
export const MANDATES = {
  talk: {
    /** Weeks to reach an agreement, refusals the player accepts. */
    weeks: 2,
    patience: [2, 4] as [number, number],
    /** A proposal this far from what he wants costs double patience. */
    farGap: 0.35,
    /** Most changes he asks for in one go. */
    maxRequests: 3,
    /** Further than this from what he wants, he does not even say what he would sign. */
    counterGap: 0.25,
  },
  /** Money at the signing: most useful amount (fixed part, share of his salary) and its effect. */
  gift: { base: 500, salary: 0.08, effect: 0.12 },
  /** Largest share of the sponsors' money: choices, effect of each point above or below the usual one. */
  sponsorShares: [0.1, 0.15, 0.2, 0.25],
  perSponsorPoint: -0.008,
  /** Personal assistance: weekly cost, effect on the chance, weekly trust and morale; families value it more. */
  care: [
    { cost: 0, effect: 0, trust: 0, morale: 0 },
    { cost: 15, effect: 0.05, trust: 0.12, morale: 0.15 },
    { cost: 40, effect: 0.1, trust: 0.25, morale: 0.3 },
  ],
  careFamily: 1.4,
  /** Trust lost when a renewal cuts one step of it. */
  careCutTrust: -6,
  /** Way out: effect, trust needed in June to keep him. */
  exit: { effect: 0.07, keepTrust: 45 },
  /** Promises after the first count less; those that match what he cares about count more. */
  secondPromise: 0.5,
  matching: 1.5,
  nearHome: { effect: 0.08, brokenTrust: -30, brokenMorale: -15 },
  /** Commission agreed for when a minor comes of age: fixed effect, effect per point above the minimum, trust needed then. */
  adult: { effect: -0.02, perPoint: -0.025, max: 0.08, keepTrust: 35 },
  promiseOf: { minutes: ['minutaggio', 'squadra'], glory: ['categoria', 'squadra'], young: ['professionista', 'minutaggio', 'squadra'] } as Record<'minutes' | 'glory' | 'young', PromiseKind[]>,
  /** What each character asks for, in order. */
  wants: {
    player: {
      soldi: ['gift', 'commission', 'sponsor', 'commission', 'commission', 'exit', 'years'],
      minutaggio: ['minutes', 'commission', 'care', 'exit', 'gift', 'years', 'commission'],
      citta: ['care', 'years', 'commission', 'care', 'gift', 'commission', 'exit'],
      gloria: ['glory', 'exit', 'sponsor', 'commission', 'years', 'gift', 'commission'],
    } as Record<Priority, MandateWant[]>,
    family: {
      casa: ['nearHome', 'care', 'adult', 'care', 'gift', 'young'],
      soldi: ['gift', 'adult', 'care', 'nearHome', 'care', 'young'],
      gioco: ['young', 'care', 'gift', 'adult', 'nearHome', 'care'],
    } as Record<FamilyWish, MandateWant[]>,
  },
};
type MandateWant = 'gift' | 'commission' | 'care' | 'exit' | 'years' | 'sponsor' | 'nearHome' | 'adult' | 'minutes' | 'glory' | 'young';

/** Calls and lunches with directors and coaches, and the favours they can do. */
export const CONTACTS = {
  /** Cost of a lunch or of a meeting to clear things up (abroad: multiplied). */
  cost: 120,
  abroadFactor: 4,
  /** Weeks between two courtesies, and between two favours, with the same person. */
  courtesyWeeks: 5,
  favourWeeks: 8,
  perSkill: 0.005,
  min: 0.05,
  max: 0.95,
  courtesy: { chiama: { base: 0.65, gain: 3 }, pranzo: { base: 0.7, gain: 8 } },
  /** Clearing things up: below this score, chance, share of the resentment that goes, change when it fails. */
  clarify: { below: -8, base: 0.5, recovers: 0.5, failed: -2 },
  /** Score needed to ask each favour. */
  favours: { esigenze: 0, proposta: 8, giovani: 8, spazio: -8 } as Partial<Record<ContactAction, number>>,
  proposal: { base: 0.45, perPoint: 0.007 },
  /** More room for a client: chance (also by his natural place), length, his morale, the coach's reaction when he says no. */
  space: { base: 0.35, perPoint: 0.008, byRole: { titolare: 0.2, rotazione: 0.05, riserva: -0.2 } as Record<SquadRole, number>, weeks: 6, morale: 4, refused: -3 },
  young: { maxAge: 21, count: 3, points: 1, noise: 4 },
  /** What coaches remember. */
  memory: { signed: 5, renewed: 2, takenAway: -5, goodInterview: 1, badInterview: -3 },
  /** Weight of the coach (per point) when his club looks for players. */
  weightPerPoint: 0.004,
  /** From this score (good or bad) the agent is told where a coach goes. */
  knownFrom: 8,
};

/** Clients as people: character, morale, promises, events. */
export const PEOPLE = {
  priorities: { soldi: 3, minutaggio: 3, citta: 2, gloria: 2 },
  moraleStart: 60,
  /** Morale per match of his club, by expected place; the last for those who only care about playing. */
  morale: {
    started: 1.6,
    benched: { titolare: -3, rotazione: -1.3, riserva: -0.4 },
    minutesFactor: 1.6,
    injured: -0.6,
    underpaid: -0.5,
    /** Salary below fair × this is low. */
    underpaidBelow: 0.75,
    noClub: -1.5,
    signed: 12,
    /** Weekly pull towards `rest`. */
    drift: 0.03,
    rest: 58,
    /** Weekly effect of morale on trust, above and below these levels. */
    happyFrom: 72,
    happyTrust: 0.15,
    unhappyBelow: 30,
    unhappyTrust: -0.5,
  },
  opinion: {
    /** How much the main priority counts more than usual. */
    priorityFactor: 1.6,
    home: 0.08,
    familyHome: 0.12,
    perMorale: 0.003,
    perLoyalty: 0.0012,
  },
  promises: {
    /** Extra chance at the first meeting, and lift for a client. */
    approachBonus: 0.12,
    trust: 4,
    morale: 6,
    max: 2,
    /** Weeks to keep each promise (a player without a club: `free`). */
    weeks: { squadra: 30, minutaggio: 26, categoria: 60, stipendio: 60, professionista: 60 },
    free: 10,
    startsShare: 0.5,
    minMatches: 8,
    raise: 1.2,
    kept: { trust: 9, morale: 8 },
    broken: { trust: -24, morale: -14, reputation: -0.4 },
  },
  events: {
    /** Weeks between two events of the same client, and weeks to decide. */
    cooldownWeeks: 9,
    decideWeeks: 2,
    /** Weekly chances once the situation exists. */
    bench: { matches: 4, chance: 0.35 },
    injury: { matches: 3, chance: 0.6 },
    leave: { morale: 32, chance: 0.3 },
    family: 0.006,
    personal: 0.004,
    scandal: 0.004,
    /** Cost of a specialist and of personal help: fixed part and share of the salary. */
    specialist: { cost: 250, share: 0.01, recovery: 0.35 },
    help: { cost: 200, share: 0.005 },
    /** Nobody answered. */
    ignored: { trust: -11, morale: -8 },
  },
  rumour: {
    cooldownWeeks: 8,
    base: 0.55,
    perNetwork: 0.004,
    /** Chance that the club discovers who spoke. */
    traced: 0.35,
    tracedPerNetwork: -0.003,
    tracedTrust: -6,
    extraClubs: 2,
  },
  /** Below this trust the agent is warned that the client may leave. */
  warnTrust: 25,
};

/** Strength, reputation, economic weight and share of home players of each league (see LeagueDef). */
export const LEAGUE_NUMBERS: Record<string, { strength: [number, number]; reputation: [number, number]; econ: number; homeShare: number }> = {
  it1: { strength: [65, 79], reputation: [62, 92], econ: 1, homeShare: 0.55 },
  it2: { strength: [60, 69], reputation: [44, 62], econ: 0.35, homeShare: 0.7 },
  it3: { strength: [54, 62], reputation: [25, 44], econ: 0.12, homeShare: 0.85 },
  it4: { strength: [47, 55], reputation: [14, 27], econ: 0.045, homeShare: 0.9 },
  it5: { strength: [41, 48], reputation: [8, 16], econ: 0.02, homeShare: 0.94 },
  en1: { strength: [70, 83], reputation: [74, 97], econ: 1.9, homeShare: 0.38 },
  en2: { strength: [63, 71], reputation: [52, 74], econ: 0.55, homeShare: 0.55 },
  en3: { strength: [59, 66], reputation: [36, 55], econ: 0.22, homeShare: 0.7 },
  en4: { strength: [52, 59], reputation: [22, 38], econ: 0.09, homeShare: 0.8 },
  fr1: { strength: [63, 79], reputation: [58, 92], econ: 0.8, homeShare: 0.55 },
  fr2: { strength: [59, 66], reputation: [38, 56], econ: 0.25, homeShare: 0.7 },
  fr3: { strength: [51, 59], reputation: [20, 38], econ: 0.08, homeShare: 0.82 },
  de1: { strength: [66, 81], reputation: [62, 95], econ: 1.1, homeShare: 0.5 },
  de2: { strength: [61, 69], reputation: [46, 62], econ: 0.4, homeShare: 0.65 },
  de3: { strength: [53, 61], reputation: [24, 44], econ: 0.12, homeShare: 0.8 },
  es1: { strength: [66, 82], reputation: [62, 96], econ: 1.15, homeShare: 0.6 },
  es2: { strength: [60, 68], reputation: [42, 60], econ: 0.32, homeShare: 0.75 },
  es3: { strength: [51, 60], reputation: [20, 42], econ: 0.08, homeShare: 0.88 },
  hr1: { strength: [57, 69], reputation: [32, 66], econ: 0.15, homeShare: 0.7 },
  gr1: { strength: [59, 71], reputation: [40, 72], econ: 0.22, homeShare: 0.5 },
  nl1: { strength: [61, 75], reputation: [44, 80], econ: 0.4, homeShare: 0.55 },
  pt1: { strength: [59, 76], reputation: [40, 86], econ: 0.35, homeShare: 0.45 },
  tr1: { strength: [61, 75], reputation: [44, 82], econ: 0.45, homeShare: 0.55 },
};

/**
 * How many times a week each action can be done. There is no limit to the total: the other actions
 * have a rule of their own (a pause, an attempt for each player, the patience of the club).
 */
export const LIMITS = {
  /** Meetings to propose a mandate. */
  meeting: 4,
  /** Players followed for a day. */
  visit: 4,
  /** Matches watched. */
  match: 3,
  /** Clients offered to clubs, for a transfer or a loan. */
  proposal: 8,
  /** Truces proposed to rivals. */
  pact: 1,
  /** Directors and coaches contacted. */
  contact: 3,
  /** Requests in the same negotiation. */
  request: 3,
} as const;

/** Skills grow with use and courses. */
export const SKILLS = {
  /** Practice needed for the next point: fixed part and part per point already owned. */
  need: { base: 6, perPoint: 0.3 },
  /** Practice from each activity. */
  practice: { contact: 1, request: 1, sign: 1, meeting: 1, event: 1, sponsor: 1.5, media: 1, search: 1, rumour: 1, minor: 2, watch: 1, match: 1, tournament: 2, exam: 3 },
  /** Courses: points gained, cost (grows with the skill), weeks between two courses. */
  course: { points: 2, cost: 350, growth: 0.035, cooldownWeeks: 6 },
};

/** Watching players: every observation narrows the estimates. */
export const SCOUTING = {
  /** Error left after n observations: 1 / (1 + factor × n), never below `floor`. */
  ovrFactor: 0.45,
  potentialFactor: 0.25,
  floor: 0.2,
  /** Part of the knowledge kept after a year. */
  yearlyMemory: 0.6,
  /** Observations given by a match (starters), a visit to one player, a tournament, a scout's report. */
  points: { match: 1, visit: 2, tournament: 1, scout: 1 },
  /** Trip to a match (abroad: × AGENT.travelAbroadFactor): cheap, because three a week can be watched. */
  matchCost: 20,
  /** Weeks of the youth tournaments, players seen, age, cost of taking part (× abroad factor). */
  tournament: { weeks: [4, 12, 20, 29, 38, 47], players: 14, maxAge: 19, cost: 150 },
  /** Extra chance at the first meeting with a player already watched. */
  approachBonus: 0.05,
  /** Players watched by a scout every week (per point of skill) and weeks between two reports. */
  scoutPerSkill: 0.08,
  scoutMaxAge: 27,
  reportWeeks: 6,
  /** Below this the memory of a player is lost. */
  forget: 0.25,
};

/** Offices: setup cost, weekly rent, places for the staff, extra clients, effect on the first meeting. */
export const OFFICES = [
  { id: 'casa', setup: 0, rent: 0, staff: 0, clients: 0, approach: 0 },
  { id: 'condiviso', setup: 1_500, rent: 70, staff: 1, clients: 1, approach: 0.02 },
  { id: 'ufficio', setup: 9_000, rent: 320, staff: 3, clients: 2, approach: 0.04 },
  { id: 'sede', setup: 60_000, rent: 1_600, staff: 6, clients: 4, approach: 0.06 },
  { id: 'palazzo', setup: 600_000, rent: 9_000, staff: 9, clients: 6, approach: 0.08 },
] as const;

export const STAFF = {
  /** Weekly pay: base × e^(growth × skill). */
  salaryBase: 30,
  salaryGrowth: 0.055,
  /** Weeks of pay owed to whoever is dismissed. */
  severanceWeeks: 4,
  /** New candidates every these weeks, how many per role, and how good (grows with the agent's reputation). */
  candidateWeeks: 6,
  candidates: 2,
  candidateSkill: { base: 28, perReputation: 0.5, spread: 9 },
  maxScouts: 3,
  /** Extra clients the agency can follow for each person employed. */
  clientsPerPerson: 1,
  /** Part of the person's skill added to the agent's own ones. */
  skillShare: { avvocato: { legal: 0.5, negotiation: 0.15 }, stampa: { network: 0.25, marketing: 0.4 } } as Partial<Record<StaffRole, Partial<Record<AgentSkillKey, number>>>>,
  /** Fitness coach: weekly chance (per point) to shorten an injury by a match, and extra growth of young clients. */
  injuryChance: 0.006,
  growth: 0.003,
  /** Mental coach: weekly morale per point, and fewer personal problems. */
  morale: 0.012,
  personal: 0.008,
  /** Accountant: part of the taxes saved per point. */
  taxSaving: 0.003,
};

/**
 * Licences of the federation: highest career level (index of AGENT.levels)
 * they allow, work abroad, minors that can be represented, yearly fee; exam:
 * reputation needed, cost, days and chance.
 */
export const LICENCES = [
  { id: 'provvisoria', maxLevel: 1, abroad: false, minors: 2, fee: 150, reputation: 0, cost: 0 },
  { id: 'nazionale', maxLevel: 2, abroad: false, minors: 5, fee: 700, reputation: 12, cost: 1_200 },
  { id: 'internazionale', maxLevel: 4, abroad: true, minors: 99, fee: 4_000, reputation: 35, cost: 8_000 },
] as const;
export const EXAM = { base: 0.35, perLegal: 0.01, harder: 0.15, min: 0.1, max: 0.95, cooldownWeeks: 8 };

/** Reputation in a foreign country where the agent is not known yet, as a share of his general one. */
export const FOREIGN_REPUTATION = 0.6;

/** Money: taxes on the season's profit, bank loans, bankruptcy. */
export const MONEY = {
  /** Looking after the clients (lawyers, trips, doctors): share of the yearly commissions of the running contracts, spread over the weeks. */
  assistance: 0.2,
  taxBrackets: [
    { upTo: 15_000, rate: 0.15 },
    { upTo: 50_000, rate: 0.25 },
    { upTo: 250_000, rate: 0.33 },
    { upTo: Infinity, rate: 0.42 },
  ],
  /** Largest bank loan by career level, yearly interest, length in weeks. */
  loanMax: [4_000, 15_000, 80_000, 500_000, 3_000_000],
  loanRate: 0.1,
  loanWeeks: [52, 104],
  /** Weeks in the red before bankruptcy, and when the bank warns. */
  redWeeks: 10,
  redWarnings: [1, 5, 9],
};

/** Goals: three for each season (by career level), and career milestones. */
export const GOALS = {
  perSeason: 3,
  season: {
    contratti: [4, 7, 10, 13, 16],
    assistiti: [4, 7, 10, 14, 18],
    incassi: [6_000, 35_000, 200_000, 1_200_000, 6_000_000],
    osservati: [90, 180, 300, 500, 800],
    sponsor: [3, 6, 9, 12, 15],
    reputazione: [6, 6, 6, 5, 3],
  } as Record<SeasonGoalKind, number[]>,
  /** Reputation for each goal reached. */
  seasonReward: 0.8,
  milestones: [
    { id: 'primoContratto', reward: 0.3 },
    { id: 'cinqueAssistiti', reward: 0.5 },
    { id: 'primoSponsor', reward: 0.3 },
    { id: 'battiRivale', reward: 0.5 },
    { id: 'licenzaNazionale', reward: 0.5 },
    { id: 'primoUfficio', reward: 0.5 },
    { id: 'conto100k', reward: 1 },
    { id: 'massimaSerie', reward: 1.5 },
    { id: 'nazionale', reward: 2 },
    { id: 'internazionale', reward: 1 },
    { id: 'conto1m', reward: 2 },
    { id: 'superAgente', reward: 0 },
  ] as { id: MilestoneId; reward: number }[],
};

/** Other agents with a name, a style and real clients. */
export const RIVALS = {
  /**
   * Agencies: in every country one for so many represented players (at least `min`), with a reputation that
   * matches the level of the players found there; and a few that work everywhere, with more clients.
   */
  agencies: { playersEach: 26, min: 3, reputation: [8, 88] as [number, number], spread: 5, edge: 12 },
  world: { count: 12, reputation: [78, 94] as [number, number], size: 2, countries: ['it', 'en', 'fr', 'de', 'es', 'pt', 'nl'] },
  /**
   * Direct competitors, the only ones who look at the user's clients: those nearest to his reputation
   * (a little above it) in his country, and the most hostile ones.
   */
  close: { count: 5, above: 12, hostile: 2, hostileBelow: -15 },
  /** Level of their clients: from + reputation × factor, ± range; and how many they look for. */
  clientOvr: { from: 38, perReputation: 0.45, range: 9 },
  clients: { base: 8, perReputation: 0.4 },
  /** Weekly chance of trying to take a client, loyalty of their own (less chance for the user), commission they ask, preferred age. */
  styles: {
    squalo: { steal: 0.045, loyalty: 0, commission: 0.07, maxAge: 99 },
    paterno: { steal: 0.008, loyalty: 0.18, commission: 0.06, maxAge: 99 },
    affarista: { steal: 0.022, loyalty: 0.05, commission: 0.035, maxAge: 99 },
    mediatico: { steal: 0.022, loyalty: 0.05, commission: 0.08, maxAge: 99 },
    talenti: { steal: 0.022, loyalty: 0.08, commission: 0.05, maxAge: 21 },
  } as Record<RivalStyle, { steal: number; loyalty: number; commission: number; maxAge: number }>,
  /** Talent hunters judge the potential: how much more a youngster looks for them, and years their first clients have had to grow. */
  hunters: { weight: 6, grown: 5 },
  /** They leave a very small agency alone, and clients who trust the agent this much. */
  minClients: 3,
  safeTrust: 88,
  /** Weight of a client in his last season of mandate. */
  lastSeasonWeight: 2.5,
  /** Chance that he leaves: base, per point of trust above 50, per point of reputation of the rival above the agent's; meeting him helps. */
  leave: { base: 0.5, perTrust: -0.011, perReputation: 0.003, meeting: -0.3, perCharisma: -0.004, min: 0.03, max: 0.9 },
  stayedTrust: 5,
  /** Complaint to the federation when the rival comes before the last season: cost, chance, damage to the rival. */
  complaint: { cost: 350, base: 0.35, perLegal: 0.006, reputation: -3 },
  /** Paid when a running mandate is broken: share of the yearly salary, minimum. */
  indemnity: { share: 0.04, min: 200 },
  /** Taking a player from another agent. */
  approach: { base: -0.24, perReputation: 0.003, unhappy: 0.14, underpaidBelow: 0.8 },
  relation: { stolen: -22, tried: -6, complaint: -15, pact: 18, brokenPact: -45, yearlyFade: 0.7 },
  /** Truce for a year: base chance, per point of relation and charisma, how many at a time. */
  pact: { base: 0.35, perRelation: 0.008, perCharisma: 0.005, max: 2, cooldownWeeks: 12 },
  /** Weekly chance that a direct competitor signs a free player the agent is following. */
  signFollowed: 0.02,
  yearlyDrift: 3,
};

/** Rules of the federation: penalty points and sanctions. */
export const FEDERATION = {
  /** Contacting somebody else's client before the last season of his mandate. */
  contact: { points: 3, found: 0.4, perLegal: -0.002 },
  /** Double mandate: a fee from the club above this share of the salary, on top of the player's commission, without declaring it. */
  conflict: { limit: 0.08, points: 4, found: 0.5, perLegal: -0.002, declaredTrust: -5 },
  /** Placing a client where another one plays in the same role. */
  sameRole: { trust: -6, morale: -6 },
  fine: { from: 4, base: 600, perPoint: 0.01 },
  suspension: { from: 8, weeks: 8, perPoint: 1 },
  /** Points that take the licence down a step. */
  downgrade: 13,
  reputation: { warning: -0.3, fine: -1, suspension: -3 },
  /** Points forgiven every summer. */
  yearly: 4,
  /** Appeal against a suspension. */
  appeal: { cost: 900, base: 0.25, perLegal: 0.007 },
};

/** Fame and conduct of the clients, press and social networks. */
export const MEDIA = {
  /** Fame a player tends to: club's reputation, his level, performances of the season (± max). */
  fame: { perClub: 0.5, fromOvr: 45, perOvr: 1.1, contribution: 18, perRating: 8, rating: 6.6, maxForm: 14, drift: 0.05, perMarketing: 0.12, minApps: 5 },
  conductStart: 70,
  /** Social networks: change of the fame he tends to, weekly conduct, chance of a crisis. */
  social: {
    riservato: { fame: -8, conduct: 0.25, crisis: 0.0005 },
    normale: { fame: 0, conduct: 0.08, crisis: 0.003 },
    provocatorio: { fame: 12, conduct: -0.25, crisis: 0.014 },
  } as Record<SocialStyle, { fame: number; conduct: number; crisis: number }>,
  scandalConduct: -18,
  /** Interviews: weeks between two, chance of doing well. */
  interview: { cooldownWeeks: 6, base: 0.6, perSkill: 0.004, badFame: 1, badConduct: -6 },
  tones: {
    elogio: { fame: 1.5, conduct: 2, morale: 1, trust: 0, club: 6, badClub: -2 },
    ambizione: { fame: 4, conduct: -2, morale: 3, trust: 2, club: -7, badClub: -14 },
    difesa: { fame: 2, conduct: 0, morale: 7, trust: 6, club: -4, badClub: -10 },
  } as Record<InterviewTone, { fame: number; conduct: number; morale: number; trust: number; club: number; badClub: number }>,
};

export const SPONSORS = {
  /** Yearly money: base × e^(growth × fame) × factor of the kind × chance. */
  base: 30,
  growth: 0.108,
  kind: { tecnico: 1.2, commerciale: 1 } as Record<SponsorKind, number>,
  spread: 0.25,
  /** Fame needed to interest anybody, and conduct below which nobody calls. */
  minFame: 12,
  minConduct: 40,
  /** Brands by size: fame from which they call, career level needed (index of AGENT.levels). */
  tiers: [
    { fame: 0, level: 0, brands: { tecnico: ['Tacco12', 'Bomber Sport', 'Zolla'], commerciale: ['Autofficina Ruota d’Oro', 'Pizzeria Corner', 'Palestra Fit Point', 'Bar Centrale'] } },
    { fame: 38, level: 1, brands: { tecnico: ['Strika', 'Vortex Football', 'Kappatre'], commerciale: ['Aranciata Solei', 'Banca Ponte', 'Occhiali Lumen', 'Snack Croc'] } },
    { fame: 65, level: 2, brands: { tecnico: ['Falcon', 'Trevo', 'Apex One'], commerciale: ['Cronos Orologi', 'Nova Mobile', 'Aerea Airlines', 'Volt Energy'] } },
  ] as { fame: number; level: number; brands: Record<SponsorKind, string[]> }[],
  /** One technical sponsor and a few others for each player. */
  max: { tecnico: 1, commerciale: 2 } as Record<SponsorKind, number>,
  years: [1, 3] as [number, number],
  /** Search: weeks between two, chance (marketing above the base skill, fame), possible second offer. */
  search: { cooldownWeeks: 8, base: 0.45, perMarketing: 0.008, perFame: 0.004 },
  /** Weekly chance per point of fame that a brand calls by itself. */
  spontaneous: 0.0003,
  lifetimeWeeks: 4,
  /** Asking for more, once: size, chance, risk that the brand leaves when it says no. */
  raise: { factor: 1.2, base: 0.45, perSkill: 0.006, leaves: 0.4 },
  /** Agent's share: choices, usual one, trust lost for every point above it. */
  shares: [0.1, 0.15, 0.2, 0.25],
  share: 0.15,
  trustPerPoint: -0.8,
  signedTrust: 3,
  signedMorale: 4,
  /** Clauses: lowest conduct, appearances below which the next instalment is halved. */
  conductClause: 35,
  minAppearances: 12,
  brokenTrust: -5,
};
