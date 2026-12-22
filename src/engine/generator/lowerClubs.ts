/**
 * Clubs of the minor divisions. Only the names are written by hand (city or
 * district plus a generic word, strongest first within each group);
 * abbreviations, colours and crest patterns are derived from them.
 */

import type { CrestPattern } from '../types';
import type { ClubRow } from './clubs';

type Zone = 'N' | 'C' | 'S';

const COLOURS: readonly [string, string][] = [
  ['#c8102e', '#ffffff'], ['#1d4f9c', '#ffffff'], ['#00843d', '#ffffff'], ['#ffd200', '#1d4f9c'], ['#111111', '#ffffff'], ['#7a1f2b', '#ffd200'],
  ['#4ea3dd', '#ffffff'], ['#f97316', '#111111'], ['#5b2a86', '#ffffff'], ['#c8102e', '#1d4f9c'], ['#00843d', '#111111'], ['#f4f4f4', '#c8102e'], ['#ffd200', '#c8102e'],
];
const PATTERNS: readonly CrestPattern[] = ['stripes', 'plain', 'halves', 'plain', 'sash', 'stripes', 'hoops', 'cross'];

/** Three capital letters from the name, unique within `used`. */
function abbreviation(name: string, used: Set<string>): string {
  const letters = name
    .normalize('NFD')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase();
  for (let i = 1; i < letters.length; i++) {
    for (let j = i + 1; j < letters.length; j++) {
      const a = letters[0] + letters[i] + letters[j];
      if (used.has(a)) continue;
      used.add(a);
      return a;
    }
  }
  throw new Error(`Nessuna sigla libera per ${name}`);
}

function rows(groups: { names: string; zone?: Zone }[]): ClubRow[] {
  const used = new Set<string>();
  let i = 0;
  return groups.flatMap(({ names, zone }) =>
    names.split(',').map((raw): ClubRow => {
      const name = raw.trim();
      const [c1, c2] = COLOURS[(i * 5) % COLOURS.length];
      const pattern = PATTERNS[(i * 3) % PATTERNS.length];
      i++;
      return zone ? [name, abbreviation(name, used), c1, c2, pattern, zone] : [name, abbreviation(name, used), c1, c2, pattern];
    }),
  );
}

export const LOWER_CLUB_DATA: Record<string, ClubRow[]> = {
  // Serie D: four groups of 18, north to south.
  it4: rows([
    { zone: 'N', names: 'Varese Sport, Pavia Club, Legnano Sporting, Cuneo Club, Savona Sport, Biella Atletico, Sanremo Club, Asti Sporting, Imperia Sport, Casale Club, Chieri Sport, Saronno Atletico, Vado Club, Bra Sporting, Lavagna Sport, Borgosesia Club, Derthona Sport, Ivrea Club' },
    { zone: 'N', names: 'Treviso Sport, Rovigo Club, Mestre Atletico, Sondrio Sport, Bassano Club, Chioggia Sporting, Seregno Sport, Lodi Club, Desenzano Sport, Este Club, Pordenone Sporting, Adria Sport, Villafranca Club, Montebelluna Sport, Caldiero Club, Merano Sport, Conegliano Atletico, Breno Club' },
    { zone: 'C', names: 'Siena Sport, Ancona Club, Grosseto Sporting, Ferrara Sport, Lucca Atletico, Massa Club, Pescia Sport, Foligno Club, Fano Sporting, Teramo Sport, Imola Club, Viterbo Sport, Chieti Atletico, L’Aquila Club, Orvieto Sport, Civitanova Club, Poggibonsi Sport, Faenza Club' },
    { zone: 'S', names: 'Reggio Calabria Sport, Caserta Club, Matera Sporting, Brindisi Sport, Acireale Club, Nocera Sport, Barletta Atletico, Andria Club, Nardò Sport, Vibo Valentia Club, Gela Sporting, Ragusa Sport, Licata Club, Martina Franca Sport, Francavilla Club, Paternò Sport, Lamezia Atletico, Olbia Sport' },
  ]),
  // Eccellenza: four groups of 16.
  it5: rows([
    { zone: 'N', names: 'Voghera Sport, Vigevano Club, Verbania Sport, Domodossola Club, Acqui Sporting, Alba Sport, Settimo Club, Rapallo Sport, Cairo Montenotte Club, Fossano Sport, Pinerolo Club, Gallarate Sport, Magenta Club, Rho Sporting, Sestri Levante Sport, Ventimiglia Club' },
    { zone: 'N', names: 'Gorizia Sport, Monfalcone Club, Schio Sport, Thiene Club, Rovereto Sporting, Bressanone Sport, Jesolo Club, Portogruaro Sport, Cantù Club, Merate Sport, Treviglio Club, Chiari Sport, Legnago Atletico, Abano Sport, Feltre Club, Cervignano Sport' },
    { zone: 'C', names: 'Viareggio Sport, Empoli Est Club, Piombino Sport, Cecina Club, Spoleto Sport, Assisi Club, Città di Castello Sport, Senigallia Club, Jesi Sporting, Macerata Sport, Fermo Club, Rieti Sport, Tivoli Club, Ostia Sport, Avezzano Club, Sulmona Sport' },
    { zone: 'S', names: 'Agrigento Sport, Marsala Club, Mazara Sport, Enna Club, Caltanissetta Sport, Modica Club, Milazzo Sport, Rossano Club, Castrovillari Sport, Palmi Club, Battipaglia Sport, Eboli Club, Molfetta Sport, Bisceglie Club, Gallipoli Sport, Nuoro Club' },
  ]),
  en4: rows([
    { names: 'Notts Lace, Swindon Red, Gillingham Blue, Walsall Saddle, Crewe Rail, Grimsby Harbour, Carlisle Border, Chesterfield Spire, Colchester Roman, Cambridge Amber, Oldham Loom, Barnet Hill, Newport Gwent, Shrewsbury Severn, Tranmere Dock, Harrogate Spa, Accrington Mill, Barrow Furness, Bromley Kent, Crawley Red, Cheltenham Regency, Salford Canal, Fleetwood Pier, Morecambe Bay' },
  ]),
  fr3: rows([
    { names: 'Caen Normandie, Dijon Bourgogne, Sochaux Doubs, Châteauroux Berry, Valenciennes Hainaut, Niort Marais, Orléans Loire, Quevilly Seine, Nîmes Gard, Ajaccio Golfe, Concarneau Cornouaille, Versailles Yvelines, Bourg Bresse, Villefranche Saône, Avranches Manche, Épinal Vosges, Cholet Maine, Fleury Essonne' },
  ]),
  de3: rows([
    { names: 'Rostock Hanse, Aachen Kaiserstadt, Essen Zeche, Osnabrück Friedensstadt, Duisburg Hafen, Regensburg Dom, Ulm Münster, Ingolstadt Donau, Saarbrücken Saar, Mannheim Quadrat, Wiesbaden Kurstadt, Cottbus Lausitz, Aue Erzgebirge, Halle Saale, Lübeck Holsten, Zwickau Mulde, Unterhaching Süd, Verl Ostwestfalen, Havelse Leine, Schweinfurt Main' },
  ]),
  es3: rows([
    { names: 'Ponferrada Bierzo, Lugo Muralla, Ferrol Ría, Pontevedra Rías, Avilés Cantábrico, Salamanca Tormes, Zamora Duero, Bilbao Ribera, Barakaldo Ría, Irún Bidasoa, Logroño Rioja, Tarazona Moncayo, Guadalajara Alcarria, Talavera Tajo, Cáceres Norba, Mérida Romana, Ávila Muralla, Segovia Acueducto, Arenteiro Miño, Unionistas Tormes' },
    { names: 'Murcia Huerta, Cartagena Puerto, Tarragona Imperial, Sabadell Vallès, Alicante Costa, Elda Vinalopó, Alcoy Sierra, Ibiza Isla, Algeciras Bahía, Linares Mina, Marbella Costa, Antequera Vega, Huelva Onuba, Jaén Olivo, Melilla Rif, Torremolinos Costa, Villarreal Azulejo, Sevilla Triana, Lorca Sol, Yecla Altiplano' },
  ]),
};
