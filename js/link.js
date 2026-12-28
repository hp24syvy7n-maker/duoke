// How the laptop and phones find each other. PeerJS introduces them; after that
// the voices go straight between the devices, encrypted.

const local = ['localhost', '127.0.0.1'].includes(globalThis.location?.hostname);

export const peerOptions = local
  ? { host: location.hostname, port: Number(location.port), path: '/signal', secure: location.protocol === 'https:', config: { iceServers: [] } }
  : {};

export const peerId = (code) => `duoke-${code}`;

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newCode() {
  return [...crypto.getRandomValues(new Uint8Array(12))].map((b) => LETTERS[b % 32]).join('');
}

/** Ask for small, frequent sound packets, so voices arrive sooner. */
export function quickSound(sdp) {
  const opus = sdp.match(/a=rtpmap:(\d+) opus\/48000/i)?.[1];
  if (!opus) return sdp;
  const wanted = 'minptime=10;useinbandfec=1;maxaveragebitrate=96000;usedtx=0;stereo=0';
  const line = new RegExp(`a=fmtp:${opus} [^\\r\\n]*`);
  const settings = `a=fmtp:${opus} ${wanted}`;
  sdp = line.test(sdp)
    ? sdp.replace(line, settings)
    : sdp.replace(new RegExp(`(a=rtpmap:${opus} [^\\r\\n]*)`), `$1\r\n${settings}`);
  return /a=ptime:/.test(sdp) ? sdp.replace(/a=ptime:\d+/, 'a=ptime:10') : sdp.replace(settings, `${settings}\r\na=ptime:10`);
}

/** Send `node`'s sound to the page in small pieces. The worklet file must be loaded first. */
export async function tap(ctx, node, onPiece) {
  if (!ctx.duokeTap) ctx.duokeTap = ctx.audioWorklet.addModule(new URL('./tap-worklet.js', import.meta.url));
  await ctx.duokeTap;
  const worklet = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
  worklet.port.onmessage = (e) => onPiece(e.data);
  node.connect(worklet);
  worklet.connect(ctx.destination); // it plays nothing, but browsers only run what is connected
  return () => {
    worklet.port.onmessage = null;
    node.disconnect(worklet);
    worklet.disconnect();
  };
}
