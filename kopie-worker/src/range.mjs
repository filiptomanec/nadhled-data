// Kus souboru podle hlavičky Range. Web posílá vždy „bytes=od-do“ (lib/server/bundle.ts), jiné tvary nejsou potřeba.

/** „bytes=od-do“ → { start, end } (včetně konce), null = nečitelný rozsah nebo rozsah mimo soubor. */
export function parseRange(header, size) {
  const match = /^bytes=(\d+)-(\d+)$/.exec(header);
  if (!match) return null;
  const start = Number(match[1]);
  const end = Math.min(Number(match[2]), size - 1);
  return start <= end ? { start, end } : null;
}

/** Odpověď 206 s požadovaným kusem, nebo 416. */
export function rangeResponse(body, header) {
  const size = body.byteLength;
  const range = parseRange(header, size);
  if (!range) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  return new Response(body.slice(range.start, range.end + 1), {
    status: 206,
    headers: {
      "Accept-Ranges": "bytes",
      "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
      "Content-Type": "application/octet-stream",
    },
  });
}
