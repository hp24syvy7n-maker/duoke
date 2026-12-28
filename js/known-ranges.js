// How low and high some well-known songs go, as MIDI notes in their original key.
// From the ranges Musicnotes lists for its sheet music, checked in December 2026. Editions
// differ, so each is one edition's range, and only a guide. Tunes sung low are often printed an
// octave up, which doesn't matter here: people sing in whichever octave suits them.
// [song, artist, lowest, highest, two parts]
export const KNOWN = [
  ['Shallow', 'Lady Gaga & Bradley Cooper', 55, 74, true],
  ['Islands in the Stream', 'Kenny Rogers & Dolly Parton', 60, 77, true],
  ['Under Pressure', 'Queen & David Bowie', 54, 81, true],
  ['Don’t Go Breaking My Heart', 'Elton John & Kiki Dee', 60, 74, true],
  ['Summer Nights', 'John Travolta & Olivia Newton-John', 60, 79, true],
  ['A Whole New World', 'Peabo Bryson & Regina Belle', 57, 77, true],
  ['Die With A Smile', 'Lady Gaga & Bruno Mars', 56, 76, true],
  ['I Got You Babe', 'Sonny & Cher', 53, 71, true],
  ['Endless Love', 'Diana Ross & Lionel Richie', 58, 75, true],
  ['You’re the One That I Want', 'John Travolta & Olivia Newton-John', 57, 76, true],
  ['Ain’t No Mountain High Enough', 'Marvin Gaye & Tammi Terrell', 57, 77, true],
  ['(I’ve Had) The Time of My Life', 'Bill Medley & Jennifer Warnes', 56, 78, true],
  ['Up Where We Belong', 'Joe Cocker & Jennifer Warnes', 57, 79, true],
  ['Just Give Me a Reason', 'Pink & Nate Ruess', 55, 79, true],
  ['Lucky', 'Jason Mraz & Colbie Caillat', 60, 79, true],
  ['Dancing Queen', 'ABBA', 52, 74],
  ['Sweet Caroline', 'Neil Diamond', 54, 76],
  ['Don’t Stop Believin’', 'Journey', 59, 73],
  ['Stand by Me', 'Ben E. King', 57, 69],
  ['Someone Like You', 'Adele', 52, 76],
  ['Rolling in the Deep', 'Adele', 58, 74],
  ['I Want It That Way', 'Backstreet Boys', 64, 83],
  ['Perfect', 'Ed Sheeran', 63, 80],
  ['Total Eclipse of the Heart', 'Bonnie Tyler', 53, 75],
  ['Livin’ on a Prayer', 'Bon Jovi', 57, 87],
  ['Wonderwall', 'Oasis', 64, 78],
  ['Take Me Home, Country Roads', 'John Denver', 61, 78],
  ['Can’t Help Falling in Love', 'Elvis Presley', 57, 73],
  ['I Will Survive', 'Gloria Gaynor', 57, 72],
  ['Love Story', 'Taylor Swift', 57, 71],
  ['Mr. Brightside', 'The Killers', 65, 80],
];
