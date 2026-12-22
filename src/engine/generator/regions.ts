/**
 * Nationalities: real countries. Player names are generated: common first
 * names of each language area plus surnames built from syllables, so full
 * names are invented and do not belong to real footballers.
 */

import type { Rng } from '../rng';

/** Name style of a language area. */
export interface NameStyle {
  id: string;
  firstNames: readonly string[];
  surnameStarts: readonly string[];
  surnameEnds: readonly string[];
}

/** Simplified flag: stripes plus an optional symbol (drawn by the UI). */
export interface FlagSpec {
  dir: 'h' | 'v';
  stripes: readonly string[];
  ratios?: readonly number[];
  symbol?: 'circle' | 'cross' | 'nordic' | 'diamond' | 'star' | 'sun' | 'checker' | 'stgeorge' | 'canton' | 'crescent';
  symbolColor?: string;
  symbolColor2?: string;
}

export interface Region {
  id: string;
  /** Country name shown in the UI (Italian). */
  name: string;
  /** Three-letter code shown in tables. */
  code: string;
  style: string;
  /** Relative frequency among foreign players. */
  weight: number;
  flag: FlagSpec;
}

const STYLES: readonly NameStyle[] = [
  {
    id: 'italian',
    firstNames: [
      'Marco', 'Luca', 'Andrea', 'Matteo', 'Lorenzo', 'Alessandro', 'Davide', 'Simone', 'Federico', 'Riccardo',
      'Gabriele', 'Tommaso', 'Nicolò', 'Filippo', 'Giacomo', 'Edoardo', 'Stefano', 'Daniele', 'Emanuele', 'Pietro',
      'Leonardo', 'Michele', 'Samuele', 'Mattia', 'Giorgio', 'Fabio', 'Paolo', 'Antonio', 'Francesco', 'Vincenzo',
      'Salvatore', 'Giuseppe', 'Alberto', 'Claudio', 'Raffaele', 'Cristian',
    ],
    surnameStarts: [
      'Bar', 'Cav', 'Dor', 'Fal', 'Gar', 'Lom', 'Mar', 'Nerv', 'Orl', 'Pell', 'Ros', 'Sab', 'Tarv', 'Vel', 'Zan',
      'Brav', 'Cerv', 'Folg', 'Gual', 'Mosc', 'Pazz', 'Sorb', 'Trev', 'Bon', 'Cap', 'Fer', 'Gal', 'Mor', 'Ser',
    ],
    surnameEnds: ['etti', 'aroni', 'ucci', 'ardini', 'ozzi', 'engo', 'atelli', 'isani', 'ovese', 'elli', 'anti', 'orio', 'acchi', 'ugno', 'ini', 'one'],
  },
  {
    id: 'french',
    firstNames: [
      'Antoine', 'Hugo', 'Lucas', 'Théo', 'Maxime', 'Julien', 'Nicolas', 'Mathis', 'Clément', 'Baptiste', 'Adrien',
      'Romain', 'Florian', 'Benjamin', 'Yanis', 'Rayan', 'Enzo', 'Louis', 'Raphaël', 'Quentin', 'Axel', 'Sacha',
    ],
    surnameStarts: ['Dub', 'Lef', 'Mar', 'Ber', 'Gir', 'Lau', 'Fau', 'Rou', 'Mor', 'Bla', 'Cha', 'Del', 'Gau', 'Pel', 'Ver', 'Bou'],
    surnameEnds: ['ois', 'ier', 'and', 'eau', 'ard', 'elle', 'ot', 'ault', 'et', 'on', 'in', 'ac'],
  },
  {
    id: 'spanish',
    firstNames: [
      'Javier', 'Pablo', 'Sergio', 'Diego', 'Álvaro', 'Iker', 'Rodrigo', 'Mateo', 'Adrián', 'Marcos', 'Rubén',
      'Gonzalo', 'Nicolás', 'Joaquín', 'Santiago', 'Facundo', 'Tomás', 'Agustín', 'Emiliano', 'Bruno', 'Camilo',
      'Andrés', 'Felipe', 'Franco',
    ],
    surnameStarts: ['Alba', 'Bel', 'Carv', 'Duer', 'Esp', 'Gal', 'Lor', 'Mend', 'Ner', 'Quint', 'Sar', 'Tov', 'Riv', 'Ver', 'Cor'],
    surnameEnds: ['ández', 'eira', 'osa', 'ales', 'uero', 'illa', 'anes', 'ido', 'arro', 'ejo', 'ez', 'ano'],
  },
  {
    id: 'portuguese',
    firstNames: [
      'João', 'Rafael', 'Gonçalo', 'Diogo', 'Tiago', 'Rúben', 'Bruno', 'André', 'Pedro', 'Gabriel', 'Lucas', 'Matheus',
      'Vinícius', 'Thiago', 'Guilherme', 'Felipe', 'Rodrigo', 'Caio', 'Danilo', 'Éverton', 'Wesley', 'Igor', 'Murilo',
    ],
    surnameStarts: ['Albu', 'Bra', 'Cor', 'Fer', 'Gou', 'Lim', 'Mou', 'Per', 'Ribe', 'Sou', 'Tei', 'Val', 'Mac', 'Nas'],
    surnameEnds: ['quino', 'ndão', 'reira', 'lho', 'tinho', 'rão', 'eiro', 'ssa', 'lves', 'nho', 'cedo'],
  },
  {
    id: 'german',
    firstNames: [
      'Lukas', 'Jonas', 'Leon', 'Niklas', 'Felix', 'Tim', 'Jan', 'Maximilian', 'Florian', 'Tobias', 'Kevin', 'Julian',
      'Moritz', 'Fabian', 'Simon', 'David', 'Elias', 'Noah', 'Robin', 'Nico',
    ],
    surnameStarts: ['Bau', 'Schm', 'Kel', 'Wag', 'Hof', 'Brau', 'Lang', 'Kraus', 'Wolf', 'Zim', 'Hart', 'Stein', 'Rich', 'Vogt'],
    surnameEnds: ['er', 'mann', 'ling', 'berg', 'hardt', 'ner', 'bach', 'inger', 'ke', 'feld'],
  },
  {
    id: 'dutch',
    firstNames: ['Daan', 'Sem', 'Lars', 'Bram', 'Jesse', 'Thijs', 'Ruben', 'Stijn', 'Joris', 'Niels', 'Teun', 'Wout', 'Jasper', 'Milan', 'Koen', 'Arne', 'Siebe'],
    surnameStarts: ['Vries', 'Bak', 'Jans', 'Vis', 'Mol', 'Berg', 'Dijk', 'Hout', 'Kamp', 'Bos', 'Wil', 'Meer'],
    surnameEnds: ['ser', 'ma', 'en', 'stra', 'huis', 'ink', 'kens', 'ers', 'man', 'hof'],
  },
  {
    id: 'slavic',
    firstNames: [
      'Luka', 'Ivan', 'Marko', 'Josip', 'Mateo', 'Nikola', 'Filip', 'Stefan', 'Dušan', 'Lazar', 'Milan', 'Petar',
      'Jakub', 'Kacper', 'Mateusz', 'Piotr', 'Bartosz', 'Kamil', 'Damian', 'Igor',
    ],
    surnameStarts: ['Brod', 'Draz', 'Hor', 'Kov', 'Lisn', 'Mrav', 'Nov', 'Pet', 'Rad', 'Stoj', 'Vel', 'Zub', 'Kraw', 'Wis'],
    surnameEnds: ['ić', 'ović', 'ski', 'enko', 'ak', 'evic', 'inski', 'ov', 'czyk', 'ek'],
  },
  {
    id: 'nordic',
    firstNames: ['Erik', 'Oscar', 'Viktor', 'Emil', 'Anton', 'Gustav', 'Jesper', 'Mikkel', 'Rasmus', 'Andreas', 'Kasper', 'Mathias', 'Sander', 'Magnus', 'Henrik', 'Tobias', 'Joakim'],
    surnameStarts: ['Ask', 'Berg', 'Dahl', 'Fjell', 'Grim', 'Hal', 'Lund', 'Mork', 'Ny', 'Strom', 'Vik', 'Ulf', 'Holm'],
    surnameEnds: ['heim', 'stad', 'vold', 'rud', 'gaard', 'sen', 'lie', 'nes', 'by', 'mo', 'qvist', 'ström'],
  },
  {
    id: 'westafrican',
    firstNames: [
      'Abdou', 'Ibrahima', 'Cheikh', 'Moussa', 'Lamine', 'Sekou', 'Kwame', 'Kofi', 'Yaw', 'Emmanuel', 'Samuel', 'Victor',
      'Chidi', 'Obinna', 'Tunde', 'Issa', 'Youssouf', 'Wilfried', 'Serge', 'Franck', 'Ismaël',
    ],
    surnameStarts: ['Ade', 'Ban', 'Dia', 'Eko', 'Kam', 'Kon', 'Mba', 'Nda', 'Oka', 'Sow', 'Tra', 'Yeb', 'Ous', 'Kou'],
    surnameEnds: ['ra', 'ye', 'oko', 'mbe', 'wale', 'ssa', 'oré', 'nde', 'aba', 'uwa', 'kité', 'ssi'],
  },
  {
    id: 'arabic',
    firstNames: ['Youssef', 'Hamza', 'Ayoub', 'Ilias', 'Bilal', 'Amine', 'Soufiane', 'Zakaria', 'Mehdi', 'Nabil', 'Adam', 'Anas', 'Karim', 'Walid', 'Sami'],
    surnameStarts: ['Ben', 'El', 'Al', 'Bou', 'Zia', 'Mou', 'Ham', 'Ouah', 'Lah', 'Tah'],
    surnameEnds: ['ali', 'aoui', 'idi', 'ani', 'iri', 'ouni', 'adi', 'oussi', 'ari'],
  },
  {
    id: 'greek',
    firstNames: ['Giorgos', 'Dimitris', 'Kostas', 'Nikos', 'Giannis', 'Christos', 'Panagiotis', 'Vasilis', 'Thanasis', 'Stelios', 'Manolis', 'Petros', 'Lefteris', 'Andreas', 'Michalis', 'Fotis'],
    surnameStarts: ['Papa', 'Kara', 'Niko', 'Geor', 'Kon', 'Dimi', 'Vlach', 'Mavro', 'Stav', 'Chris', 'Theo', 'Kal'],
    surnameEnds: ['poulos', 'idis', 'akis', 'opoulos', 'iou', 'atos', 'elis', 'oglou', 'aris', 'tsis'],
  },
  {
    id: 'turkish',
    firstNames: ['Emre', 'Burak', 'Mert', 'Arda', 'Kerem', 'Ozan', 'Cengiz', 'Hakan', 'Yusuf', 'Okay', 'Berkan', 'Kaan', 'Semih', 'Baris', 'Umut', 'Cenk', 'Irfan', 'Efe'],
    surnameStarts: ['Yil', 'Kay', 'Demir', 'Ak', 'Kara', 'Ozt', 'Cel', 'Sahin', 'Ars', 'Gun', 'Tek', 'Bas'],
    surnameEnds: ['maz', 'dag', 'kaya', 'soy', 'turk', 'oglu', 'can', 'han', 'er', 'ci'],
  },
  {
    id: 'english',
    firstNames: ['Jack', 'Harry', 'Callum', 'Mason', 'Jordan', 'Ryan', 'Connor', 'Liam', 'Kyle', 'Jamie', 'Declan', 'Ben', 'Joe', 'Tom', 'Luke', 'Sean', 'Aidan', 'Cian'],
    surnameStarts: ['Ash', 'Brad', 'Carr', 'Dun', 'Glen', 'Har', 'Kil', 'Mor', 'Pen', 'Tre', 'Whit', 'Fair'],
    surnameEnds: ['ley', 'ton', 'ford', 'wood', 'more', 'ham', 'well', 'by', 'son', 'gan'],
  },
];

export const NAME_STYLES: Record<string, NameStyle> = Object.fromEntries(STYLES.map((s) => [s.id, s]));

const v = (...stripes: string[]): FlagSpec => ({ dir: 'v', stripes });
const h = (...stripes: string[]): FlagSpec => ({ dir: 'h', stripes });

export const REGIONS: readonly Region[] = [
  { id: 'it', name: 'Italia', code: 'ITA', style: 'italian', weight: 0, flag: v('#009246', '#ffffff', '#ce2b37') },
  { id: 'fr', name: 'Francia', code: 'FRA', style: 'french', weight: 6, flag: v('#0055a4', '#ffffff', '#ef4135') },
  { id: 'es', name: 'Spagna', code: 'ESP', style: 'spanish', weight: 4, flag: { ...h('#aa151b', '#f1bf00', '#aa151b'), ratios: [1, 2, 1] } },
  { id: 'pt', name: 'Portogallo', code: 'POR', style: 'portuguese', weight: 3, flag: { ...v('#046a38', '#da291c'), ratios: [2, 3], symbol: 'circle', symbolColor: '#ffe900' } },
  { id: 'br', name: 'Brasile', code: 'BRA', style: 'portuguese', weight: 6, flag: { ...h('#009c3b'), symbol: 'diamond', symbolColor: '#ffdf00', symbolColor2: '#002776' } },
  { id: 'ar', name: 'Argentina', code: 'ARG', style: 'spanish', weight: 6, flag: { ...h('#74acdf', '#ffffff', '#74acdf'), symbol: 'sun', symbolColor: '#f6b40e' } },
  { id: 'uy', name: 'Uruguay', code: 'URU', style: 'spanish', weight: 3, flag: { ...h('#ffffff', '#0038a8', '#ffffff', '#0038a8', '#ffffff'), symbol: 'sun', symbolColor: '#fcd116' } },
  { id: 'co', name: 'Colombia', code: 'COL', style: 'spanish', weight: 3, flag: { ...h('#fcd116', '#003893', '#ce1126'), ratios: [2, 1, 1] } },
  { id: 'de', name: 'Germania', code: 'GER', style: 'german', weight: 3, flag: h('#000000', '#dd0000', '#ffce00') },
  { id: 'at', name: 'Austria', code: 'AUT', style: 'german', weight: 2, flag: h('#ed2939', '#ffffff', '#ed2939') },
  { id: 'ch', name: 'Svizzera', code: 'SUI', style: 'german', weight: 3, flag: { ...h('#d52b1e'), symbol: 'cross', symbolColor: '#ffffff' } },
  { id: 'nl', name: 'Paesi Bassi', code: 'NED', style: 'dutch', weight: 4, flag: h('#ae1c28', '#ffffff', '#21468b') },
  { id: 'be', name: 'Belgio', code: 'BEL', style: 'french', weight: 3, flag: v('#000000', '#fdda24', '#ef3340') },
  { id: 'hr', name: 'Croazia', code: 'CRO', style: 'slavic', weight: 4, flag: { ...h('#ff0000', '#ffffff', '#171796'), symbol: 'checker', symbolColor: '#ff0000' } },
  { id: 'rs', name: 'Serbia', code: 'SRB', style: 'slavic', weight: 4, flag: h('#c6363c', '#0c4076', '#ffffff') },
  { id: 'pl', name: 'Polonia', code: 'POL', style: 'slavic', weight: 4, flag: h('#ffffff', '#dc143c') },
  { id: 'se', name: 'Svezia', code: 'SWE', style: 'nordic', weight: 2, flag: { ...h('#006aa7'), symbol: 'nordic', symbolColor: '#fecc00' } },
  { id: 'dk', name: 'Danimarca', code: 'DEN', style: 'nordic', weight: 4, flag: { ...h('#c8102e'), symbol: 'nordic', symbolColor: '#ffffff' } },
  { id: 'no', name: 'Norvegia', code: 'NOR', style: 'nordic', weight: 2, flag: { ...h('#ba0c2f'), symbol: 'nordic', symbolColor: '#ffffff', symbolColor2: '#00205b' } },
  { id: 'ng', name: 'Nigeria', code: 'NGA', style: 'westafrican', weight: 4, flag: v('#008751', '#ffffff', '#008751') },
  { id: 'sn', name: 'Senegal', code: 'SEN', style: 'westafrican', weight: 4, flag: { ...v('#00853f', '#fdef42', '#e31b23'), symbol: 'star', symbolColor: '#00853f' } },
  { id: 'gh', name: 'Ghana', code: 'GHA', style: 'westafrican', weight: 3, flag: { ...h('#ce1126', '#fcd116', '#006b3f'), symbol: 'star', symbolColor: '#000000' } },
  { id: 'ci', name: "Costa d'Avorio", code: 'CIV', style: 'westafrican', weight: 3, flag: v('#f77f00', '#ffffff', '#009e60') },
  { id: 'ma', name: 'Marocco', code: 'MAR', style: 'arabic', weight: 3, flag: { ...h('#c1272d'), symbol: 'star', symbolColor: '#006233' } },
  { id: 'en', name: 'Inghilterra', code: 'ENG', style: 'english', weight: 2, flag: { ...h('#ffffff'), symbol: 'stgeorge', symbolColor: '#ce1124' } },
  { id: 'ie', name: 'Irlanda', code: 'IRL', style: 'english', weight: 1, flag: v('#169b62', '#ffffff', '#ff883e') },
  { id: 'gr', name: 'Grecia', code: 'GRE', style: 'greek', weight: 2, flag: { ...h('#0d5eaf', '#ffffff', '#0d5eaf', '#ffffff', '#0d5eaf', '#ffffff', '#0d5eaf', '#ffffff', '#0d5eaf'), symbol: 'canton', symbolColor: '#ffffff' } },
  { id: 'tr', name: 'Turchia', code: 'TUR', style: 'turkish', weight: 2, flag: { ...h('#e30a17'), symbol: 'crescent', symbolColor: '#ffffff' } },
];

export const REGION_BY_ID: Record<string, Region> = Object.fromEntries(REGIONS.map((r) => [r.id, r]));

/** Old fictional nationalities (saves of version 1-2) mapped to real countries. */
export const LEGACY_REGION_MAP: Record<string, string> = {
  valmora: 'it',
  nordhavia: 'se',
  castaria: 'es',
  brannoch: 'ie',
  zoravia: 'hr',
  ombassa: 'ng',
  lusquera: 'br',
};

export function generateName(rng: Rng, region: Region): { firstName: string; lastName: string } {
  const style = NAME_STYLES[region.style];
  const firstName = rng.pick(style.firstNames);
  const lastName = rng.pick(style.surnameStarts) + rng.pick(style.surnameEnds);
  return { firstName, lastName };
}

/** Picks the birth country of a new player. */
export function pickRegion(rng: Rng, homeRegionId: string, homeShare: number): Region {
  if (rng.chance(homeShare)) return REGION_BY_ID[homeRegionId];
  const foreign = REGIONS.filter((r) => r.id !== homeRegionId);
  return rng.weighted(foreign, (r) => r.weight);
}
