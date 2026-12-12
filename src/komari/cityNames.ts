import type { Lang } from "../meridian/i18n.ts";
import { cityKey, cityRegion } from "./cityKey.ts";

type Names = Record<string, string[]>;
const loaded = new Map<string, Names>();
const pending = new Set<string>();
const retryAfter = new Map<string, number>();

export function regionalCityName(cc: string, city: string, lang: Lang): string {
  if (lang === "en") return city;
  const part = cityRegion(cc);
  const pair = part && loaded.get(part)?.[cityKey(cc, city)];
  if (!pair) return city;
  return lang === "zh-Hant" ? pair[1] ?? pair[0] : pair[0];
}

// Called after the synchronous render. Only unresolved city labels need a local data file.
// Never make map rendering, IP lookup or language switching wait for a chunk.
export function loadCityNames(
  servers: readonly { cc: string; city: string }[],
  lang: Lang,
  redraw: () => void,
) {
  if (lang === "en") return;
  for (const { cc, city } of servers) {
    if (!city || !/\p{L}/u.test(city) || /^\p{Script=Han}[\p{Script=Han}·-]*$/u.test(city)) continue;
    const part = cityRegion(cc);
    if (!part || loaded.has(part) || pending.has(part) || (retryAfter.get(part) ?? 0) > Date.now()) continue;
    pending.add(part);
    import(`./places/cities-${part}.js`).then(
      ({ default: names }) => {
        loaded.set(part, names);
        pending.delete(part);
        redraw();
      },
      () => {
        pending.delete(part);
        retryAfter.set(part, Date.now() + 60_000);
      },
    );
  }
}
