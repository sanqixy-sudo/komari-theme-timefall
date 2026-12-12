import { currentLang } from "../meridian/i18n";
import type { Availability, StatusEvent, StatusPayload, StatusServer } from "../meridian/status/types";
import { applyIpCityLocations, resolveNodesGeo } from "./cityResolver";
import type { IpCityLocation } from "./ipGeo";
import type { LiveDataSnapshot, NodeBasicInfo, PublicInfo } from "./types";

const ids = new Map<string, number>();
const lastState = new Map<number, boolean>();
const events: StatusEvent[] = [];

export function nodeId(uuid: string): number {
  let id = ids.get(uuid);
  if (id === undefined) {
    id = ids.size + 1;
    ids.set(uuid, id);
  }
  return id;
}

function percent(used: number, total: number) {
  return total > 0 ? (100 * used) / total : 0;
}

function quotaUsed(up: number, down: number, type: string | undefined) {
  switch (type) {
    case "up": return up;
    case "down": return down;
    case "max": return Math.max(up, down);
    case "min": return Math.min(up, down);
    default: return up + down;
  }
}

function quotaMode(type: string | undefined): "both" | "up" | "down" | "max" {
  if (type === "up" || type === "down" || type === "max") return type;
  return "both";
}

export function last30Days(): string[] {
  const out: string[] = [];
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  for (let i = 29; i >= 0; i--) {
    const x = new Date(d.getTime() - i * 86_400_000);
    const y = x.getFullYear();
    const m = String(x.getMonth() + 1).padStart(2, "0");
    const day = String(x.getDate()).padStart(2, "0");
    out.push(`${y}-${m}-${day}`);
  }
  return out;
}

const COUNTRY_TZ: Record<string, string> = {
  JP: "Asia/Tokyo",
  KR: "Asia/Seoul",
  CN: "Asia/Shanghai",
  HK: "Asia/Hong_Kong",
  TW: "Asia/Taipei",
  MO: "Asia/Macau",
  SG: "Asia/Singapore",
  MY: "Asia/Kuala_Lumpur",
  TH: "Asia/Bangkok",
  VN: "Asia/Ho_Chi_Minh",
  PH: "Asia/Manila",
  ID: "Asia/Jakarta",
  IN: "Asia/Kolkata",
  AE: "Asia/Dubai",
  IL: "Asia/Jerusalem",
  TR: "Europe/Istanbul",
  GB: "Europe/London",
  IE: "Europe/Dublin",
  FR: "Europe/Paris",
  DE: "Europe/Berlin",
  NL: "Europe/Amsterdam",
  BE: "Europe/Brussels",
  CH: "Europe/Zurich",
  AT: "Europe/Vienna",
  IT: "Europe/Rome",
  ES: "Europe/Madrid",
  PT: "Europe/Lisbon",
  PL: "Europe/Warsaw",
  CZ: "Europe/Prague",
  SE: "Europe/Stockholm",
  NO: "Europe/Oslo",
  DK: "Europe/Copenhagen",
  FI: "Europe/Helsinki",
  IS: "Atlantic/Reykjavik",
  RO: "Europe/Bucharest",
  UA: "Europe/Kyiv",
  GR: "Europe/Athens",
  AU: "Australia/Sydney",
  NZ: "Pacific/Auckland",
  BR: "America/Sao_Paulo",
  AR: "America/Argentina/Buenos_Aires",
  CL: "America/Santiago",
  MX: "America/Mexico_City",
  ZA: "Africa/Johannesburg",
};

function timezoneFor(cc: string, lng?: number): string | undefined {
  if (cc === "US" && lng != null) {
    if (lng < -114) return "America/Los_Angeles";
    if (lng < -102) return "America/Denver";
    if (lng < -86) return "America/Chicago";
    return "America/New_York";
  }
  if (cc === "CA" && lng != null) {
    if (lng < -114) return "America/Vancouver";
    if (lng < -100) return "America/Edmonton";
    return "America/Toronto";
  }
  if (cc === "RU" && lng != null) {
    if (lng < 55) return "Europe/Moscow";
    if (lng < 100) return "Asia/Novosibirsk";
    return "Asia/Vladivostok";
  }
  return COUNTRY_TZ[cc];
}

export interface NodeMeta {
  uuid: string;
  originalCity?: string;
  weight?: number;
  gpu?: string;
  group?: string;
  tags?: string;
  remark?: string;
  price?: number;
  currency?: string;
  billingCycle?: number;
}

const nodeMetaById = new Map<number, NodeMeta>();

export function getNodeMeta(id: number): NodeMeta | undefined {
  return nodeMetaById.get(id);
}

export function makePayload(
  info: PublicInfo,
  nodes: NodeBasicInfo[],
  snapshot: LiveDataSnapshot,
  demo = false,
  demoEvents?: StatusEvent[],
  ipLocations?: Map<string, IpCityLocation>,
  availabilityByUuid?: Map<string, Availability>,
): StatusPayload {
  const lang = currentLang();
  const coordinates = info.theme_settings?.custom_coordinates;
  const localGeo = resolveNodesGeo(nodes, typeof coordinates === "string" ? coordinates : undefined, lang);
  const geo = ipLocations && ipLocations.size > 0
    ? applyIpCityLocations(nodes, localGeo, ipLocations, lang)
    : localGeo;
  const online = new Set(snapshot.online);
  const now = Math.floor(Date.now() / 1000);
  const activeIds = new Set<number>();
  let traffic = 0;
  const servers = nodes.map((node): StatusServer => {
    const id = nodeId(node.uuid);
    activeIds.add(id);
    const location = geo.get(node.uuid);
    nodeMetaById.set(id, {
      uuid: node.uuid,
      originalCity: location?.originalCity,
      weight: node.weight ?? 0,
      gpu: node.gpu_name || undefined,
      group: node.group || undefined,
      tags: node.tags || undefined,
      remark: node.public_remark || undefined,
      price: node.price || undefined,
      currency: node.currency || undefined,
      billingCycle: node.billing_cycle || undefined,
    });
    const isOnline = online.has(node.uuid);
    if (lastState.has(id) && lastState.get(id) !== isOnline) {
      events.push({ t: now, server_id: id, kind: isOnline ? "online" : "offline", message: "" });
    }
    lastState.set(id, isOnline);
    const live = snapshot.data[node.uuid];
    const { totalUp = 0, totalDown = 0, up = 0, down = 0 } = live?.network ?? {};
    const quota = node.traffic_limit;
    traffic += totalUp + totalDown;
    const expiry = Date.parse(node.expired_at);
    const cc = location?.countryCode === "UN" ? "" : location?.countryCode ?? "";
    const addrs = [node.ipv4, node.ipv6].filter((x): x is string => typeof x === "string" && x.trim().length > 0);
    const hasHost = Boolean(
      node.os || node.kernel_version || node.virtualization || node.arch || node.cpu_name || node.cpu_cores || node.mem_total || node.disk_total,
    );
    const uptime = live?.uptime ?? 0;
    const booted = isOnline && uptime > 0 ? Math.max(0, now - uptime) : undefined;
    return {
      id,
      name: node.name,
      cc,
      city: location?.source === "country" ? "" : location?.cityLabel ?? "",
      loc: location ? [location.lat, location.lng] : undefined,
      tz: timezoneFor(cc, location?.lng),
      approx: location?.source === "country",
      online: isOnline,
      since: booted ?? 0,
      availability: demo ? {
        d30: isOnline ? 99.98 : 98.2,
        h24: isOnline ? 100 : 96.4,
        days: Array.from({ length: 30 }, (_, i) => (i === 29 && !isOnline ? 96.4 : 100)),
        down: Array.from({ length: 30 }, (_, i) => (i === 29 && !isOnline ? 52 : 0)),
      } : (availabilityByUuid?.get(node.uuid) ?? null),
      speed: isOnline && live ? { up, down } : undefined,
      sys: isOnline && live ? {
        cpu: live.cpu.usage,
        mem: percent(live.ram.used, node.mem_total),
        disk: percent(live.disk.used, node.disk_total),
        uptime,
        booted,
        cores: node.cpu_cores,
        load: [live.load.load1, live.load.load5, live.load.load15],
        mem_used: live.ram.used,
        mem_total: node.mem_total,
        swap_used: live.swap.used,
        swap_total: node.swap_total,
        disk_used: live.disk.used,
        disk_total: node.disk_total,
        tcp: live.connections.tcp,
        udp: live.connections.udp,
      } : undefined,
      addrs: addrs.length ? addrs : undefined,
      host: hasHost ? {
        os: node.os || undefined,
        kernel: node.kernel_version || undefined,
        virt: node.virtualization ? node.virtualization.toLowerCase() : undefined,
        arch: node.arch || undefined,
        cpu: node.cpu_name || undefined,
        cores: node.cpu_cores || undefined,
        mem: node.mem_total || undefined,
        disk: node.disk_total || undefined,
      } : undefined,
      bandwidth: quota > 0 && live ? {
        used: quotaUsed(totalUp, totalDown, node.traffic_limit_type),
        limit: quota,
        reset_day: 0,
        next_reset: 0,
        mode: quotaMode(node.traffic_limit_type),
      } : undefined,
      cycle: live ? { up: totalUp, down: totalDown, start: 0 } : undefined,
      expires: Number.isFinite(expiry) && expiry > 0 ? new Date(expiry).toISOString().slice(0, 10) : undefined,
    };
  });
  for (const id of lastState.keys()) if (!activeIds.has(id)) lastState.delete(id);
  if (events.length > 100) events.splice(0, events.length - 100);
  const hubValue = info.theme_settings?.hub_location;
  const pair = typeof hubValue === "string" && hubValue.trim()
    ? hubValue.split(/\s*[,，]\s*/).map(value => value.trim() ? Number(value) : NaN)
    : [];
  const [lat, lon] = pair;
  const hub = pair.length === 2 && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? { loc: [lat, lon] as [number, number], city: "", cc: "" }
    : undefined;
  const mergedEvents = [
    ...(demoEvents ?? []),
    ...events.filter(event => activeIds.has(event.server_id)),
  ].sort((a, b) => b.t - a.t);
  const announcement = typeof info.theme_settings?.announcement === "string" ? info.theme_settings.announcement.trim() : "";
  return {
    title: displaySiteName(info),
    about: info.description,
    maintenance: announcement || undefined,
    timezone: "",
    generated_at: now,
    days: last30Days(),
    servers,
    hub,
    events: mergedEvents,
    totals: {
      servers: servers.length,
      online: servers.filter(server => server.online).length,
      up: servers.reduce((sum, server) => sum + (server.speed?.up ?? 0), 0),
      down: servers.reduce((sum, server) => sum + (server.speed?.down ?? 0), 0),
      traffic,
    },
  };
}

export function displaySiteName(info: PublicInfo): string {
  const custom = typeof info.theme_settings?.custom_title === "string" ? info.theme_settings.custom_title.trim() : "";
  return custom || info.sitename || "";
}

let warnThreshold = 80;

export function setWarnThreshold(value: unknown) {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  warnThreshold = Number.isFinite(n) && n >= 1 && n <= 100 ? n : 80;
}

export function getWarnThreshold(): number {
  return warnThreshold;
}

export function nodeLevel(server: StatusServer): string {
  if (!server.online) return "crit";
  const peak = Math.max(server.sys?.cpu ?? 0, server.sys?.mem ?? 0, server.sys?.disk ?? 0);
  return peak >= warnThreshold ? "warn" : "good";
}
