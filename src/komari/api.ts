import type { AccountInfo, LiveDataSnapshot, LiveRecord, NodeBasicInfo, PublicInfo } from "./types";
import { KomariRPC2Client } from "./rpc2";

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    credentials: "same-origin",
    ...init,
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const ct = resp.headers.get("content-type") || "";
  if (!ct.includes("application/json")) {
    throw new Error("Non-JSON response");
  }
  return (await resp.json()) as T;
}

export function normalizeRpcLiveStatus(result: Record<string, any>): LiveDataSnapshot {
  const online: string[] = [];
  const data: Record<string, LiveRecord> = {};

  for (const [uuid, raw] of Object.entries(result || {})) {
    const r = raw as any;
    if (!r || typeof r !== "object") continue;
    const id = typeof r.client === "string" && r.client ? r.client : uuid;
    if (r.online) online.push(id);

    data[id] = {
      cpu: { usage: typeof r.cpu === "number" ? r.cpu : r.cpu?.usage ?? 0 },
      ram: { used: typeof r.ram === "number" ? r.ram : r.ram?.used ?? 0 },
      swap: { used: typeof r.swap === "number" ? r.swap : r.swap?.used ?? 0 },
      load: {
        load1: typeof r.load === "number" ? r.load : r.load?.load1 ?? 0,
        load5: typeof r.load5 === "number" ? r.load5 : r.load?.load5 ?? 0,
        load15: typeof r.load15 === "number" ? r.load15 : r.load?.load15 ?? 0,
      },
      disk: { used: typeof r.disk === "number" ? r.disk : r.disk?.used ?? 0 },
      network: {
        up: r.net_out ?? r.network?.up ?? 0,
        down: r.net_in ?? r.network?.down ?? 0,
        totalUp: r.net_total_out ?? r.net_total_up ?? r.network?.totalUp ?? 0,
        totalDown: r.net_total_in ?? r.net_total_down ?? r.network?.totalDown ?? 0,
      },
      connections: {
        tcp: typeof r.connections === "number" ? r.connections : r.connections?.tcp ?? 0,
        udp: r.connections_udp ?? r.connections?.udp ?? 0,
      },
      gpu:
        typeof r.gpu === "number"
          ? { count: 1, average_usage: r.gpu }
          : r.gpu && typeof r.gpu === "object"
            ? { count: r.gpu.count ?? 1, average_usage: r.gpu.average_usage ?? 0 }
            : undefined,
      temp: typeof r.temp === "number" ? r.temp : undefined,
      uptime: r.uptime ?? 0,
      process: r.process ?? 0,
      message: r.message ?? "",
      updated_at: r.time ?? r.updated_at ?? new Date().toISOString(),
    };
  }

  return { online, data };
}

export class KomariApiAdapter {
  readonly rpc = new KomariRPC2Client("/api/rpc2");

  async getPublicInfo(): Promise<PublicInfo> {
    const res = await fetchJson<{ status: string; data: PublicInfo }>("/api/public");
    if (!res || !res.data) throw new Error("Empty public info");
    return res.data;
  }

  async getMe(): Promise<AccountInfo> {
    return fetchJson<AccountInfo>("/api/me");
  }

  async login(payload: { username: string; password: string; twoFactor?: string }) {
    const body: Record<string, string> = {
      username: payload.username,
      password: payload.password,
    };
    if (payload.twoFactor) {
      body["2fa_code"] = payload.twoFactor;
    }
    const resp = await fetch("/api/login", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || json.status === "error") {
      throw new Error(json.message || `Login failed (${resp.status})`);
    }
    return json;
  }

  async getNodes(): Promise<NodeBasicInfo[]> {
    try {
      const result = await this.rpc.call<undefined, Record<string, NodeBasicInfo>>("common:getNodes");
      if (result && typeof result === "object") {
        return Object.values(result).map((n) => ({
          ...n,
          version: n.version ?? "",
          weight: n.weight ?? 0,
          price: n.price ?? 0,
          tags: n.tags ?? "",
          billing_cycle: n.billing_cycle ?? 0,
          currency: n.currency ?? "",
          group: n.group ?? "",
          traffic_limit: n.traffic_limit ?? 0,
          expired_at: n.expired_at ?? "",
          created_at: n.created_at ?? "",
          updated_at: n.updated_at ?? "",
        }));
      }
    } catch {
      // fallback to REST /api/nodes
    }

    const rest = await fetchJson<{ status: string; data: NodeBasicInfo[] }>("/api/nodes");
    return Array.isArray(rest.data) ? rest.data : [];
  }

  async getNodesLatestStatus(): Promise<LiveDataSnapshot> {
    const result = await this.rpc.call<undefined, Record<string, any>>(
      "common:getNodesLatestStatus",
    );
    return normalizeRpcLiveStatus(result);
  }

  async getHistory(uuid: string, hours: number, type = "all"): Promise<HistoryRecord[]> {
    const query = new URLSearchParams({ uuid, hours: String(hours), load_type: type });
    const result = await fetchJson<{ data?: { records?: HistoryRecord[] } }>(
      `/api/records/load?${query}`,
    );
    return Array.isArray(result.data?.records) ? result.data.records : [];
  }

  private pingTasksCache: { at: number; tasks: PingTask[] } | null = null;

  async getPublicPingTasks(): Promise<PingTask[]> {
    if (this.pingTasksCache && Date.now() - this.pingTasksCache.at < 60_000) {
      return this.pingTasksCache.tasks;
    }
    try {
      const res = await fetchJson<{ data?: PingTask[] }>("/api/task/ping");
      const tasks = Array.isArray(res.data) ? res.data : [];
      this.pingTasksCache = { at: Date.now(), tasks };
      return tasks;
    } catch {
      return [];
    }
  }

  async getPingRecords(uuid: string | undefined, hours: number, taskId?: number): Promise<PingRecordsResponse> {
    try {
      const query = new URLSearchParams({ hours: String(hours) });
      if (uuid) query.set("uuid", uuid);
      if (taskId !== undefined) query.set("task_id", String(taskId));
      const res = await fetchJson<{ data?: PingRecordsResponse }>(`/api/records/ping?${query}`);
      return {
        records: Array.isArray(res.data?.records) ? res.data.records : [],
        tasks: Array.isArray(res.data?.tasks) ? res.data.tasks : [],
      };
    } catch {
      return { records: [], tasks: [] };
    }
  }

  async queryMetrics(params: {
    metric_keys: string[];
    entity_ids?: string[];
    hours: number;
    max_points?: number;
    aggregation?: string;
    fill_empty?: boolean;
  }): Promise<QueryMetricsResponse | null> {
    try {
      return await this.rpc.call<typeof params, QueryMetricsResponse>("public:queryMetrics", params, 20000);
    } catch {
      return null;
    }
  }

  async getNodeRecent(uuid: string): Promise<LiveRecord[]> {
    const res = await fetchJson<{ data?: any[] }>(`/api/recent/${encodeURIComponent(uuid)}`);
    if (!Array.isArray(res?.data)) return [];
    return res.data.map((r) => ({
      cpu: { usage: typeof r.cpu === "number" ? r.cpu : r.cpu?.usage ?? 0 },
      ram: { used: typeof r.ram === "number" ? r.ram : r.ram?.used ?? 0 },
      swap: { used: typeof r.swap === "number" ? r.swap : r.swap?.used ?? 0 },
      load: {
        load1: typeof r.load === "number" ? r.load : r.load?.load1 ?? 0,
        load5: r.load5 ?? r.load?.load5 ?? 0,
        load15: r.load15 ?? r.load?.load15 ?? 0,
      },
      disk: { used: typeof r.disk === "number" ? r.disk : r.disk?.used ?? 0 },
      network: {
        up: r.net_out ?? r.network?.up ?? 0,
        down: r.net_in ?? r.network?.down ?? 0,
        totalUp: r.net_total_up ?? r.network?.totalUp ?? 0,
        totalDown: r.net_total_down ?? r.network?.totalDown ?? 0,
      },
      connections: {
        tcp: typeof r.connections === "number" ? r.connections : r.connections?.tcp ?? 0,
        udp: r.connections_udp ?? r.connections?.udp ?? 0,
      },
      temp: typeof r.temp === "number" ? r.temp : undefined,
      uptime: r.uptime ?? 0,
      process: r.process ?? 0,
      message: r.message ?? "",
      updated_at: r.time ?? r.updated_at ?? new Date().toISOString(),
    }));
  }

}

export const komariApi = new KomariApiAdapter();

export interface HistoryRecord {
  time: string;
  cpu?: number | null;
  ram?: number | null;
  swap?: number | null;
  disk?: number | null;
  load?: number | null;
  load5?: number | null;
  load15?: number | null;
  temp?: number | null;
  net_out?: number | null;
  net_in?: number | null;
  connections?: number | null;
  connections_udp?: number | null;
  process?: number | null;
  network?: { up?: number; down?: number };
}

export interface PingRecord {
  task_id: number;
  time: string;
  value: number;
  client?: string;
}

export interface PingTask {
  id: number;
  name: string;
  type?: string;
  interval?: number;
  clients?: string[];
}

export interface PingRecordsResponse {
  records: PingRecord[];
  tasks?: PingTask[];
}

export interface MetricPoint {
  time: string;
  value: number | null;
}

export interface MetricSeries {
  metric_key: string;
  entity_id: string;
  interval_seconds?: number;
  points: MetricPoint[];
}

export interface QueryMetricsResponse {
  start?: string;
  end?: string;
  series: MetricSeries[];
  count?: number;
}
