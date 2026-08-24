// NIBE Professional has no public product-lookup API, so we fetch the
// public (no-login-required) spare parts page for the article number and
// pull the model name out of the embedded page data. The product's data
// there is escaped JSON (Next.js RSC payload), shaped like:
//   \"artNo\":\"065697\", ... \"model\":[{...,\"contents\":{\"title\":\"S1256\"}}],
//   \"contents\":{\"title\":\"NIBE S1256-8 CU EM 3X400V\", ...}
// The product's own display name is always the "contents.title" that comes
// right after the model array closes — the array's own nested title is just
// the short model code, and only some product lines prefix the display name
// with "NIBE" (e.g. VVM-series titles like "VVM S325 CU 3X400" don't), so we
// key on that structural position rather than on the "NIBE " text.
export async function scrapeModelName(articleNumber: string): Promise<string | null> {
  const url = `https://professional.nibe.eu/sv-se/product-spare-parts/search/${articleNumber}`;
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  if (!response.ok) return null;

  const html = await response.text();
  const artNoIndex = html.indexOf(`\\"artNo\\":\\"${articleNumber}\\"`);
  if (artNoIndex === -1) return null;

  const window = html.slice(artNoIndex, artNoIndex + 5000);
  const match = window.match(/\\"model\\":\[[\s\S]*?\],\\"contents\\":\{\\"title\\":\\"([^\\"]+)\\"/);
  return match ? match[1].trim() : null;
}
