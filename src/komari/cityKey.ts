import { continent } from "./regions.ts";

// Match a complete locality within one country. Do not use fuzzy node/airport keywords for IP results.
export function cityKey(cc: string, city: string): string {
  const name = city.normalize("NFKD").toLowerCase()
    .replace(/\s*\([^()]*\)\s*$/, "")
    .replace(/\p{M}/gu, "")
    .replace(/[\s._,'’‐‑–-]+/gu, "");
  return cc + "/" + name;
}

export function cityRegion(cc: string): string | undefined {
  if (cc === "US" || cc === "CN" || cc === "RU") return cc.toLowerCase();
  if (/^(HK|MO|TW|JP|KR|KP|MN)$/.test(cc)) return "east-asia";
  if (cc === "GS") return "south-america";
  return continent.get(cc)?.toLowerCase().replace(" ", "-");
}
