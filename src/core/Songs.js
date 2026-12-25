/*
 * Repertorio original del juego: melodías, riffs y letra de batería escritos para Skitch Storm. No cita ni adapta canciones
 * existentes y no usa grabaciones ni samples, así que no arrastra licencias de terceros.
 *
 * Cómo se lee un compás de guitarra: fichas separadas por espacios que reparten el compás en partes iguales.
 *   E   acorde de quinta abierto     e   el mismo, apagado con la palma     -   deja sonar     .   silencio     E*8   repite
 * Una nota puede llevar octava (D2, C#5). Secciones: g guitarra, l melodía, d batería, n repeticiones, b '8' = bajo en corcheas.
 */
const P = (s) => s.split('|').map((x) => x.trim());

export const SONGS = [
  { name: 'ASFALTO CALIENTE', style: 'punk rock', bpm: 184,
    order: 'intro verse chorus verse chorus bridge solo chorus end', parts: {
      intro: { g: P('A*8 | A*8 | D*8 | E E E E E - E E'), d: 'toms' },
      verse: { g: P('a*8 | a a a a a a A - | d*8 | d d d d d d D - | f#*8 | f# f# f# f# f# f# F# - | e*8 | E*8'), d: 'punk' },
      chorus: { g: P('A*8 | E*8 | F#*8 | D*8 | A*8 | E*8 | D*8 | E*8'), d: 'punkRide', l: P('C#5 - B4 A4 - E5 - - | B4 - - A4 B4 - G#4 - | A4 - A4 B4 C#5 - B4 A4 | F#4 - A4 - D5 - C#5 - | C#5 - B4 A4 - E5 - F#5 | E5 - - D5 C#5 - B4 - | D5 - D5 C#5 B4 - A4 - | B4 - C#5 - B4 - G#4 -') },
      bridge: { g: P('F# - - - - - - - | D - - - - - D D | A - - - - - - - | E - - - E - E - | F# - - - - - - - | D - - - - - D D | B - - - - - B B | E E E E E E E E'), d: 'half', l: P('. . A4 - C#5 - A4 - | F#4 - - - . . . . | . . E4 - A4 - C#5 - | B4 - - - . . . .') },
      solo: { g: P('A*8 | A*8 | D*8 | D*8 | F#*8 | E*8 | D*8 | E*8'), d: 'punk', l: P('A4 C#5 E5 C#5 A5 - E5 - | F#5 E5 C#5 E5 B4 C#5 A4 - | D5 F#5 A5 F#5 D5 - B4 - | A4 B4 D5 E5 F#5 - - - | A5 - F#5 E5 C#5 - B4 A4 | G#4 B4 E5 B4 G#5 - E5 - | F#5 E5 D5 B4 A4 B4 D5 F#5 | E5 - - - E5 F#5 G#5 B5') },
      end: { g: P('A - - - - - - - | - - - - - - - -'), d: 'end', b: 'f' } } },

  { name: 'PARAGOLPES', style: 'rock', bpm: 138,
    order: 'intro verse chorus riff verse chorus solo chorus end', parts: {
      intro: { g: P('e e G - e e A - | e e A# - A - G - | e e G - e e A - | D - C# - C - B -'), d: 'hats', n: 2 },
      riff: { g: P('e e G - e e A - | e e A# - A - G - | e e G - e e A - | D - C# - C - B -'), d: 'rock' },
      verse: { g: P('e e e e e e G - | e e e e A - G - | e e e e e e G - | C - - - D - - -'), d: 'rock', n: 2 },
      chorus: { g: P('E - - E - E E - | G - - G - G G - | D - - D - D D - | A - - A C - B -'), d: 'open', n: 2, b: '8', l: P('B4 - - - G4 - A4 - | B4 - - D5 - - B4 - | A4 - - - F#4 - G4 - | A4 - - - G4 - F#4 - | B4 - - - G4 - A4 - | D5 - - E5 - - D5 - | A4 - - - D5 - B4 - | A4 - G4 - E4 - - -') },
      solo: { g: P('e e G - e e A - | e e A# - A - G - | e e G - e e A - | D - C# - C - B -'), d: 'open', n: 2, l: P('E5 - D5 B4 A4 B4 G4 A4 | E4 - G4 - A4 A#4 B4 - | D5 E5 D5 B4 G5 - E5 - | D5 - C#5 - C5 - B4 - | E5 G5 E5 D5 B4 D5 E5 G5 | A5 - G5 E5 D5 E5 D5 B4 | A4 B4 D5 B4 E5 - - G5 | F#5 - E5 - D#5 - B4 -') },
      end: { g: P('E - - - - - - - | - - - - - - - -'), d: 'end', b: 'f' } } },

  { name: 'SIN FRENOS', style: 'hardcore', bpm: 206,
    order: 'intro verse verse chorus verse chorus mosh solo chorus end', parts: {
      intro: { g: P('E - - - - - - - | F - - - G - - - | E*8 | F F F F G G G G'), d: 'build' },
      verse: { g: P('E*8 | E E E E G G F# F# | E*8 | A# A# A# A# A A G G'), d: 'dbeat', n: 2 },
      chorus: { g: P('C*8 | G*8 | A*8 | F F F F G G G G'), d: 'punkRide', n: 2, l: P('E5 - - D5 - - C5 - | B4 - - G4 - - B4 - | C5 - - A4 - - E5 - | F5 - E5 - D5 - B4 - | E5 - - G5 - - E5 - | D5 - - B4 - - G4 - | A4 - - C5 - - E5 - | F5 - - - G5 - - -') },
      mosh: { g: P('e e e E - . e e | e e e F - . G - | e e e E - . e e | A# - - - A - - -'), d: 'half', n: 2 },
      solo: { g: P('E*8 | G*8 | A*8 | C C C C B B B B'), d: 'dbeat', n: 2, l: P('E5 G5 E5 D5 E5 D5 B4 G4 | B4 D5 B4 G4 D5 - B4 - | A4 C5 E5 C5 A5 - G5 - | E5 - C5 - D#5 - F#5 - | B5 - G5 - E5 - G5 - | D5 G5 B5 G5 D5 - - - | C5 E5 A5 E5 C5 E5 A5 - | G5 - E5 - F#5 - B5 -') },
      end: { g: P('E - - - - - - - | - - - - - - - -'), d: 'end', b: 'f' } } },

  { name: 'CADENA OXIDADA', style: 'metal callejero', bpm: 116,
    order: 'intro verse chorus verse chorus break solo chorus end', parts: {
      intro: { g: P('D2 - - - d2 d2 F2 - d2 d2 d2 d2 G2 - F2 - | D2 - - - d2 d2 G#2 - G2 - F2 - d2 d2 C2 -'), d: 'rock', n: 2 },
      verse: { g: P('d2 . d2 d2 . d2 F2 - d2 . d2 d2 . d2 G2 - | d2 . d2 d2 . d2 G#2 - G2 - F2 - d2 - C2 -'), d: 'groove', n: 4 },
      chorus: { g: P('D2 - - - - - D2 - F2 - - - - - F2 - | C3 - - - - - C3 - G2 - - - - - G2 - | D2 - - - - - D2 - F2 - - - - - F2 - | A#2 - - - - - A#2 - C3 - - - A2 - - -'), d: 'open', n: 2, b: '8', l: P('D5 - - C5 A4 - - - | G4 - A4 - G4 - F4 - | D5 - - F5 D5 - C5 - | A#4 - - - A4 - G4 -') },
      break: { g: P('D2 - - - - - - - . . d2 d2 d2 . d2 d2 | F2 - - - - - - - . . d2 d2 d2 . d2 d2 | G2 - - - - - - - . . d2 d2 d2 . d2 d2 | G#2 - - - G2 - - - F2 - - - C2 - - -'), d: 'half', n: 1 },
      solo: { g: P('d2 . d2 d2 . d2 F2 - d2 . d2 d2 . d2 G2 - | d2 . d2 d2 . d2 G#2 - G2 - F2 - d2 - C2 -'), d: 'rock', n: 3, l: P('D5 - F5 D5 C5 A4 C5 - | A4 G4 F4 G4 A4 - - - | D5 F5 G5 F5 A5 - G5 F5 | D5 - C5 - A4 C5 D5 - | F5 - - D5 G5 - - F5 | G#5 G5 F5 D5 C5 D5 A4 -') },
      end: { g: P('D2 - - - - - - - - - - - - - - - | - - - -'), d: 'end', b: 'f' } } },

  { name: 'MAREA NEGRA', style: 'surf punk', bpm: 172,
    order: 'intro verse verse chorus verse bridge chorus end', parts: {
      intro: { g: P('A - - - - - - - | G - - - - - - - | F - - - - - - - | E - - - E E E E'), d: 'toms', trem: 1, l: P('A4 - - - C5 - - - | B4 - - - D5 - - - | A4 - - - F4 - - - | G#4 - - - B4 - - -') },
      verse: { g: P('a a A a a A a a | a a A a a A a a | d d D d d D d d | e e E e e E e e'), d: 'surf', n: 2, trem: 1, l: P('A4 - C5 - E5 - C5 - | D5 - C5 - B4 - A4 - | F5 - E5 - D5 - A4 - | B4 - - - G#4 - - - | A4 - C5 - E5 - G5 - | F5 - E5 - C5 - A4 - | D5 - F5 - A5 - F5 - | E5 - - - B4 - E5 -') },
      chorus: { g: P('F*8 | C*8 | G*8 | A*8 | F*8 | C*8 | E*8 | E E E E E - E -'), d: 'punkRide', l: P('A4 - C5 - F5 - E5 - | E5 - - D5 C5 - - - | B4 - D5 - G5 - F5 - | E5 - - - C5 - A4 - | A4 - C5 - F5 - A5 - | G5 - - E5 C5 - - - | B4 - C5 - B4 - G#4 - | E5 - - - - - - -') },
      bridge: { g: P('D - - - - - - - | A - - - - - - - | D - - - - - - - | E - - - E - E -'), d: 'half', n: 2, l: P('F5 - - E5 - - D5 - | C5 - - A4 - - - - | D5 - - F5 - - A5 - | G#5 - - - E5 - - -') },
      end: { g: P('A - - - - - - - | - - - - - - - -'), d: 'end', b: 'f' } } },
];

/** Batería en semicorcheas. K bombo, S caja, H hi-hat, O hi-hat abierto, R ride, C crash, T toms, L tom de piso. */
export const DRUMS = {
  punk: { K: 'x.....x.x.x.....', S: '....x.......x...', H: 'X.x.X.x.X.x.X.x.' },
  punkRide: { K: 'x.....x.x.x...x.', S: '....x.......x...', O: 'X...x...X...x...', R: '..x...x...x...x.' },
  dbeat: { K: 'x..x..x.x..x..x.', S: '....x.......x...', O: 'X...X...X...X...' },
  rock: { K: 'x.....x.x.......', S: '....x.......x...', H: 'X.x.X.x.X.x.X.x.' },
  groove: { K: 'x.xx.x..x.xx.x..', S: '....x.......x..o', H: 'X...x...X...x...' },
  open: { K: 'x.....x.x.x.....', S: '....x.......x...', O: 'X...X...X...X...' },
  half: { K: 'x.....x.........', S: '........x.......', O: 'X...x...X...x...' },
  surf: { K: 'x.......x.......', S: '....x.x.....x...', R: 'X.x.X.x.X.x.X.x.' },
  toms: { K: 'x...x...x...x...', L: 'x.x.x.x.x.x.x.x.', T: '......x.......x.' },
  hats: { K: 'x.......x.......', H: 'X.x.X.x.X.x.X.x.' },
  build: { K: 'x...x...x...x...', S: 'o.o.o.o.o.o.x.x.', H: 'X...X...X...X...' },
  end: {},
};
export const FILLS = [{ S: 'x.xxx.xx' }, { S: 'xxxx....', T: '....xx..', L: '......xx' }, { K: 'x...x...', S: '..xx..xx' }, { T: 'x.x.....', L: '....x.x.', S: '.x.x.x.x' }];
