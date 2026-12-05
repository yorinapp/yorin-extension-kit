// A small HLS master-playlist reader for the harness's live probe (the SDK's is sdk/media/hls.ts).
const attributes = (list) => Object.fromEntries([...list.matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)].map((m) => [m[1], m[2].replace(/^"|"$/g, "")]));

export function parseHlsMasterLite(text, baseUrl) {
  const variants = [];
  const media = [];
  let pending = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#EXT-X-STREAM-INF:")) pending = attributes(line.slice(18));
    else if (line.startsWith("#EXT-X-MEDIA:")) {
      const a = attributes(line.slice(13));
      media.push({ type: a.TYPE, name: a.NAME, language: a.LANGUAGE, uri: a.URI });
    } else if (pending && line && !line.startsWith("#")) {
      variants.push({ url: new URL(line, baseUrl).href, bandwidth: Number(pending.BANDWIDTH) || null, resolution: pending.RESOLUTION, codecs: pending.CODECS, name: pending.NAME });
      pending = null;
    }
  }
  return { variants, media };
}
