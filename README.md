# Duoke

Karaoke for two people in the same room. A laptop shows the song and plays the
sound; each singer's phone is a microphone and nothing else.

This is step 1, the sound test: join two phones, see both pitch lines live,
measure the delay, and try the voices through the speakers.

Live at https://hp24syvy7n-maker.github.io/duoke/ (GitHub Pages, from `main`).

## How it fits together

- `index.html`, `js/host.js`: the laptop. `js/singer.js` keeps what it knows about each singer, `js/chart.js` draws the lines, `js/speakers.js` plays the voices and stops squeals, `js/delay.js` measures the delay.
- `mic.html`, `js/mic.js`: the phone. It finds the pitch itself (`js/pitch.js`) and sends that and the voice.
- `js/link.js`: joining. PeerJS's free public service introduces the devices. After that the voices go straight between them, encrypted. If a direct route is blocked, they go through PeerJS's relay.

There is no build step: the files are the site. It must be served over https,
because phones only allow microphones on secure pages.

## Running it here

    npm install
    npm start          # http://localhost:8080
    npm test           # pitch and delay

These need PulseAudio, Playwright and Chromium. They run a laptop and phones as
real browsers, with virtual speakers and microphones between them:

    node test/browser.mjs            # or give it the live address
    node test/speakers.mjs plays     # also: squeal, loud, delay

Libraries kept in `vendor/`: PeerJS 1.5.4 and qrcode-generator 1.4.4, both MIT.
The Geist typeface in `fonts/` is under the SIL Open Font License.
