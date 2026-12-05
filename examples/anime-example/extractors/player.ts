// Example Anime (example media source for a fake site): the embedded player host
// (player.example.invalid) → VideoSource[].
//
// One file per embed host. The player answers with an AES-encrypted stream URL, subtitles and
// intro/outro times; the stream is an HLS master, which becomes "auto" plus one source per
// height. Only the master playlist is read: segments are the player's job, never the source's.
import { type MediaClient, prelude, qualitySources, type VideoSource } from "@sdk/media";
import type { PlayerSourceDto } from "../dto";
import { PLAYER_IV_HEX, PLAYER_KEY_HEX } from "../keys";

const PLAYER_ORIGIN = "https://player.example.invalid";
const USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

/** `https://player.example.invalid/embed/<id>` → its sources, labelled with the server's name. */
export async function extractPlayer(client: MediaClient, embedUrl: string, label: string, kind: "sub" | "dub", maxHeight: number): Promise<VideoSource[]> {
  const id = /\/embed\/([A-Za-z0-9]+)/.exec(embedUrl)?.[1];
  if (!id) throw new Error(`Unknown player URL ${embedUrl}`);
  const info = (await client.get(`${PLAYER_ORIGIN}/api/source/${id}`, { referer: embedUrl, xhr: true })).parseAs<PlayerSourceDto>();

  // The host's AES (native on every platform), not a JavaScript one.
  const plain = await prelude().aesDecrypt({ mode: "cbc", keyHex: PLAYER_KEY_HEX, ivHex: PLAYER_IV_HEX, dataB64: info.data });
  const { hls } = JSON.parse(plain) as { hls: string };

  // The players send these headers with every playlist, segment, key and subtitle request.
  const headers = { Referer: `${PLAYER_ORIGIN}/`, Origin: PLAYER_ORIGIN, "User-Agent": USER_AGENT };
  const skips = [
    ...(info.intro ? [{ type: "intro" as const, start: info.intro.start, end: info.intro.end }] : []),
    ...(info.outro ? [{ type: "outro" as const, start: info.outro.start, end: info.outro.end }] : []),
  ];
  const subtitles = info.tracks.map((track) => ({ url: track.file, lang: track.lang, label: track.label, format: "vtt" as const, default: Boolean(track.default) }));

  const master = await client.get(hls, { headers });
  return qualitySources(master.url, master.body, { container: "hls", headers, kind, audioLang: kind === "dub" ? "en" : "ja", label, subtitles, skips }, { maxHeight });
}
