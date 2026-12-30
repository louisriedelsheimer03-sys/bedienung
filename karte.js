// Karte und Tische. Nur diese Datei ändern, wenn sich Preise oder Gerichte ändern.
// Preise in Cent: 350 = 3,50 €. Die "id" nicht ändern, daran hängt die Statistik.

// Anzahl Tische pro Reihe, von links nach rechts (zusammen 52)
const REIHEN = [3, 5, 6, 6, 6, 6, 6, 6, 5, 3];
const PLAETZE_PRO_TISCH = 6;

const SCHNELLNOTIZEN = ['ohne Zwiebeln', 'ohne Brot'];

const KARTE = [
  {
    reiter: 'Getränke',
    gruppen: [
      {
        titel: '',
        produkte: [
          { id: 'weizen', name: 'Weizen', preis: 350, auswahl: [
            { id: 'hell', kurz: 'hell', name: 'Weizen hell' },
            { id: 'dunkel', kurz: 'dunkel', name: 'Weizen dunkel' },
            { id: 'alkoholfrei', kurz: 'alkoholfrei', name: 'Weizen alkoholfrei' },
          ] },
          { id: 'bier', name: 'Bier hell', preis: 350 },
          { id: 'radler', name: 'Radler', preis: 350 },
          { id: 'russ', name: 'Russ', preis: 350 },
          { id: 'weinschorle', name: 'Weinschorle', preis: 350 },
          { id: 'colamix', name: 'Cola-Mix', preis: 250 },
          { id: 'limo', name: 'Limo', preis: 250, auswahl: [
            { id: 'weiss', kurz: 'weiß', name: 'Limo weiß' },
            { id: 'gelb', kurz: 'gelb', name: 'Limo gelb' },
          ] },
          { id: 'apfelschorle', name: 'Apfelschorle', preis: 250 },
          { id: 'holunderschorle', name: 'Holunderschorle', preis: 250 },
          { id: 'johannisbeerschorle', name: 'Johannisbeerschorle', preis: 250 },
          { id: 'wasser', name: 'Mineralwasser', preis: 250 },
          { id: 'kaffee', name: 'Kaffee', preis: 200 },
          { id: 'tee', name: 'Tee', preis: 200 },
          { id: 'gluehwein', name: 'Glühwein', preis: 300 },
        ],
      },
    ],
  },
  {
    reiter: 'Essen',
    gruppen: [
      {
        titel: 'Brotzeiten',
        produkte: [
          { id: 'wurstsalat', name: 'Wurstsalat', preis: 850 },
          { id: 'schweizer', name: 'Schweizer Wurstsalat', preis: 950 },
          { id: 'romadur', name: 'Saurer Romadur', preis: 650 },
          { id: 'obatzder', name: 'Obatzderbrot', preis: 300 },
          { id: 'griebenschmalz', name: 'Griebenschmalzbrot', preis: 300 },
          { id: 'baguette', name: 'Tomate-Mozzarella-Baguette', preis: 400 },
        ],
      },
      {
        titel: 'Warme Gerichte',
        produkte: [
          { id: 'wiener', name: 'Wiener', preis: 400, auswahl: [
            { id: 'brot', kurz: 'nur mit Brot', name: 'Wiener mit Brot' },
            { id: 'kartoffelsalat', kurz: 'mit Kartoffelsalat', name: 'Wiener mit Kartoffelsalat', preis: 550 },
          ] },
          { id: 'depreziner', name: 'Depreziner', preis: 400, auswahl: [
            { id: 'brot', kurz: 'nur mit Brot', name: 'Depreziner mit Brot' },
            { id: 'kartoffelsalat', kurz: 'mit Kartoffelsalat', name: 'Depreziner mit Kartoffelsalat', preis: 550 },
          ] },
          { id: 'kaesspatzen', name: 'Kässpatzen', preis: 900 },
          { id: 'gulaschsuppe', name: 'Gulaschsuppe', preis: 650 },
        ],
      },
      {
        titel: 'Salate',
        produkte: [
          { id: 'salatpute', name: 'Salat mit Putenstreifen', preis: 1050 },
          { id: 'salat', name: 'Gemischter Salat', preis: 800 },
        ],
      },
      {
        titel: 'Nachspeisen',
        produkte: [
          // "auch": so wurde es vorher unter Sonstiges eingetippt, zählt in der Statistik hier mit
          { id: 'eisbrownie', name: 'Eis mit Brownie', preis: 500, auch: ['BMI'] },
          { id: 'heisseliebe', name: 'Heiße Liebe', preis: 500, auch: ['EHI'] },
        ],
      },
    ],
  },
];
