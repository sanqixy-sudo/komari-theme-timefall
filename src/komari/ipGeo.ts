import type { NodeBasicInfo } from "./types";

export interface IpCityLocation {
  lat: number;
  lng: number;
  city: string;
  countryCode?: string;
}

// Multi-provider fallback with 30-day localStorage cache (zero external dependencies).
const providers = [
  { url: (ip: string) => `https://api.ip.sb/geoip/${ip}`, blockedUntil: 0 },
  { url: (ip: string) => `https://ipwho.is/${ip}`, blockedUntil: 0 },
  { url: (ip: string) => `https://ipinfo.io/${ip}/json`, blockedUntil: 0 },
  { url: (ip: string) => `https://ipapi.co/${ip}/json/`, blockedUntil: 0 },
];

const CACHE_PREFIX = "komari-timefall:ip-geo:v1:";
const SUCCESS_TTL = 30 * 24 * 60 * 60 * 1000;
const FAILURE_TTL = 2 * 60 * 1000;
const PROVIDER_COOLDOWN = 45 * 1000;
const BATCH_SIZE = 4;

const memoryCache = new Map<string, { expiresAt: number; geo: IpCityLocation | null }>();

export function parseCoordinate(value: unknown, limit: number): number | null {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && Math.abs(number) <= limit
    ? number
    : null;
}

function isPublicIPv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  const [a, b, c] = nums;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return false; // link-local
  if (a === 172 && b >= 16 && b <= 31) return false; // RFC1918
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false; // IETF / TEST-NET-1
  if (a === 192 && b === 168) return false; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmark
  if (a === 198 && b === 51 && c === 100) return false; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false; // TEST-NET-3
  if (a >= 224) return false; // multicast / reserved
  return true;
}

function isPublicIPv6(ip: string): boolean {
  if (!ip.includes(":") || /[^0-9a-f:.]/i.test(ip)) return false;
  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1") return false;
  // IPv4-mapped ::ffff:a.b.c.d
  const v4Match = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Match) return isPublicIPv4(v4Match[1]);
  // Reject non-global prefixes: loopback, link-local (fe80::/10), ULA (fc00::/7), multicast (ff00::/8), docs (2001:db8::/32)
  const first = lower.split(":")[0];
  if (!first) return false;
  const lead = parseInt(first, 16);
  if (!Number.isFinite(lead)) return false;
  if (lead >= 0xfc00 && lead <= 0xfdff) return false; // ULA
  if (lead >= 0xfe80 && lead <= 0xfebf) return false; // link-local
  if (lead >= 0xff00) return false; // multicast
  if (lower.startsWith("2001:db8:") || lower.startsWith("2001:0db8:")) return false;
  // Global unicast is 2000::/3 (0x2000 .. 0x3fff)
  return lead >= 0x2000 && lead <= 0x3fff;
}

export function getNodePublicIps(node: NodeBasicInfo): string[] {
  const ips = new Set<string>();
  for (const value of [node.ipv4, node.ipv6]) {
    const ip = typeof value === "string" ? value.trim() : "";
    if (!ip || !/^[\da-f:.]+$/i.test(ip)) continue;
    if (ip.includes(":")) {
      if (isPublicIPv6(ip)) ips.add(ip.toLowerCase());
    } else if (isPublicIPv4(ip)) {
      ips.add(ip);
    }
  }
  return [...ips];
}

function cleanLabel(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return !trimmed || /^(?:unknown|n\/?a|none|-+)$/i.test(trimmed) ? "" : trimmed;
}

function parseLocation(payload: Record<string, unknown>): IpCityLocation | null {
  if (payload.success === false || payload.error) return null;

  const [rawLat, rawLng] = typeof payload.loc === "string"
    ? payload.loc.split(",")
    : [payload.latitude, payload.longitude];
  const lat = parseCoordinate(rawLat, 90);
  const lng = parseCoordinate(rawLng, 180);
  if (lat === null || lng === null) return null;

  const country = payload.country_code ?? payload.country;
  const countryCode = typeof country === "string" && /^[a-z]{2}$/i.test(country)
    ? country.toUpperCase()
    : undefined;

  // Keep valid coordinates even when a datacenter IP omits `city` (e.g. SG/HK/small states).
  const city =
    cleanLabel(payload.city) ||
    cleanLabel(payload.region) ||
    cleanLabel(payload.region_name) ||
    cleanLabel(payload.country_name) ||
    countryCode ||
    `${lat.toFixed(2)}, ${lng.toFixed(2)}`;

  return { lat, lng, city, countryCode };
}

function readCache(ip: string): IpCityLocation | null | undefined {
  const mem = memoryCache.get(ip);
  if (mem && mem.expiresAt > Date.now()) return mem.geo;
  try {
    const raw = window.localStorage.getItem(CACHE_PREFIX + ip);
    if (!raw) return undefined;
    const entry = JSON.parse(raw);
    if (!entry || !Number.isFinite(entry.expiresAt) || entry.expiresAt <= Date.now()) {
      window.localStorage.removeItem(CACHE_PREFIX + ip);
      return undefined;
    }
    if (entry.geo === null) {
      memoryCache.set(ip, { expiresAt: entry.expiresAt, geo: null });
      return null;
    }
    const parsed = parseLocation(entry.geo);
    if (parsed) memoryCache.set(ip, { expiresAt: entry.expiresAt, geo: parsed });
    return parsed ?? undefined;
  } catch {
    return undefined;
  }
}

function writeCache(ip: string, geo: IpCityLocation | null) {
  const expiresAt = Date.now() + (geo ? SUCCESS_TTL : FAILURE_TTL);
  memoryCache.set(ip, { expiresAt, geo });
  try {
    const payload = geo && {
      city: geo.city,
      country_code: geo.countryCode,
      latitude: geo.lat,
      longitude: geo.lng,
    };
    window.localStorage.setItem(CACHE_PREFIX + ip, JSON.stringify({ expiresAt, geo: payload }));
  } catch {
    // Local storage can be unavailable or full.
  }
}

export function readCachedIpLocations(nodes: NodeBasicInfo[]): Map<string, IpCityLocation> {
  const out = new Map<string, IpCityLocation>();
  for (const node of nodes) {
    for (const ip of getNodePublicIps(node)) {
      const cached = readCache(ip);
      if (cached) out.set(ip, cached);
    }
  }
  return out;
}

async function lookupIpCity(ip: string, signal: AbortSignal): Promise<IpCityLocation | null> {
  const cached = readCache(ip);
  if (cached !== undefined) return cached;

  for (const provider of providers) {
    if (signal.aborted) return null;
    if (provider.blockedUntil > Date.now()) continue;
    try {
      const timeout = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(5000) : undefined;
      const combined = timeout && typeof AbortSignal.any === "function" ? AbortSignal.any([signal, timeout]) : signal;
      const response = await fetch(provider.url(encodeURIComponent(ip)), {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: combined,
      });
      if (!response.ok) {
        if (response.status === 403 || response.status === 429 || response.status >= 500) {
          provider.blockedUntil = Date.now() + PROVIDER_COOLDOWN;
        }
        continue;
      }

      const payload = await response.json();
      const geo = payload && typeof payload === "object" ? parseLocation(payload) : null;
      if (geo && !signal.aborted) {
        writeCache(ip, geo);
        return geo;
      }
    } catch {
      if (!signal.aborted) provider.blockedUntil = Date.now() + PROVIDER_COOLDOWN;
    }
  }

  if (!signal.aborted) writeCache(ip, null);
  return null;
}

export async function resolveNodeIpCities(
  nodes: NodeBasicInfo[],
  signal: AbortSignal,
  onLocation: (ip: string, location: IpCityLocation) => void,
) {
  const candidates = nodes.map(getNodePublicIps).filter((ips) => ips.length > 0);
  const pending = new Map<string, Promise<IpCityLocation | null>>();

  for (let start = 0; start < candidates.length && !signal.aborted; start += BATCH_SIZE) {
    await Promise.all(
      candidates.slice(start, start + BATCH_SIZE).map(async (ips) => {
        for (const ip of ips) {
          if (signal.aborted) return;
          let lookup = pending.get(ip);
          if (!lookup) {
            lookup = lookupIpCity(ip, signal).then((geo) => {
              if (geo && !signal.aborted) onLocation(ip, geo);
              return geo;
            });
            pending.set(ip, lookup);
          }
          if (await lookup) return;
        }
      }),
    );
  }
}
