# Duoke

Karaoke for two people in the same room. A laptop shows the song and plays the
sound; each singer's phone is a microphone and nothing else.

So far: join two phones, find songs on YouTube or add your own files, and sing
them as a duet, a battle or a relay, with live pitch lines and scores. Afterwards,
hear your best moment again, practise a line, and see who has won what. Duoke can
also find how low and high you both sing, and mark the songs and keys that suit you.

Live at https://hp24syvy7n-maker.github.io/duoke/ (GitHub Pages, from `main`).

## How it fits together

- `index.html`, `js/host.js`: the laptop. `js/singer.js` keeps what it knows about each singer, `js/chart.js` draws the lines, `js/speakers.js` plays the voices and stops squeals, `js/delay.js` measures the delay.
- `mic.html`, `js/mic.js`: the phone. It finds the pitch itself (`js/pitch.js`) and sends that and the voice.
- `js/songs.js`: the song screen. `js/youtube.js` searches, `js/titles.js` works out the song, artist and key from a video's title, `js/words.js` gets timed words from LRCLIB, and `js/store.js` keeps everything in the browser.
- `js/stage.js`: the singing screen and pause. `js/players.js` plays a YouTube video or your own file, `js/lines.js` shows the words, `js/live.js` shows both voices.
- `js/plan.js` shares out the lines for a duet or relay, `js/score.js` marks them, `js/battle.js` hands out power-ups, and `js/board.js` shows it all.
- `js/after.js`: the results, and playing the best moment back. `js/takes.js` keeps each voice in memory while you sing and lines it up with its pitch line. `js/practice.js` repeats one line, `js/history.js` looks back at every song, and `js/moments.js` picks out the best and hardest lines.
- `js/ranging.js` finds how low and high you sing, `js/fit.js` works out which songs and keys suit you, and `js/known-ranges.js` lists how far some well-known songs go.
- `js/timing.js` matches the song to the clock, and `js/screens.js` shows one screen at a time.
- `js/key.js` works out a song's key by listening, `js/notes.js` reads UltraStar files, and `js/daisy.js` is a song that comes with Duoke, notes and all.
- `js/link.js`: joining. PeerJS's free public service introduces the devices. After that the voices go straight between them, encrypted. If a direct route is blocked, they go through PeerJS's relay.

Searching YouTube needs a free YouTube Data API v3 key. Duoke asks for it on the
song screen and keeps it in that browser. Never put a key in this repository: it
is public. A key allows 100 searches a day, and Duoke remembers each search for a
week. Pasted YouTube links and your own files need no key.

Your own files really change key. A YouTube video's sound may not be altered, so
there another key means another video.

Scores follow the tune where it is known: "Daisy Bell", and any song you add an
UltraStar notes file to. For everything else Duoke works out the song's key, by
listening to your file or to the room through the phones, and scores singing in key.

The video is one element that floats over the space each screen leaves for it
(`.slot`), because moving it about the page would start it again.

There is no build step: the files are the site. It must be served over https,
because phones only allow microphones on secure pages.

## Running it here

    npm install
    npm start          # http://localhost:8080
    npm test           # pitch, delay, titles, words, key, scores, parts, best moments and voice ranges

These need PulseAudio, Playwright and Chromium. They run a laptop and phones as
real browsers, with virtual speakers and microphones between them:

    node test/browser.mjs            # or give it the live address
    node test/speakers.mjs plays     # also: squeal, loud, after, delay
    node test/songs.mjs search       # also: video, file. YouTube and LRCLIB are stand-ins
    node test/modes.mjs battle       # also: duet, relay, key, video. Two made-up singers sing along
    node test/after.mjs results      # also: alone, practice, history, range, video
    node test/real.mjs               # the real YouTube and LRCLIB, or give it the live address

Libraries kept in `vendor/`: PeerJS 1.5.4, qrcode-generator 1.4.4 and Signalsmith
Stretch 1.3.2, all MIT.
The Geist typeface in `fonts/` is under the SIL Open Font License.
