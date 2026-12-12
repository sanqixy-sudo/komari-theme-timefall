export type TrafficLimitType = "sum" | "max" | "min" | "up" | "down";

export interface NodeBasicInfo {
  uuid: string;
  name: string;
  cpu_name: string;
  virtualization: string;
  arch: string;
  cpu_cores: number;
  cpu_physical_cores?: number;
  os: string;
  kernel_version: string;
  gpu_name: string;
  region: string;
  remark?: string;
  public_remark?: string;
  mem_total: number;
  swap_total: number;
  disk_total: number;
  version: string;
  weight: number;
  price: number;
  tags: string;
  billing_cycle: number;
  auto_renewal?: boolean;
  currency: string;
  group: string;
  traffic_limit: number;
  traffic_limit_type?: TrafficLimitType | string;
  expired_at: string;
  created_at: string;
  updated_at: string;
  ipv4?: string;
  ipv6?: string;
}

export interface LiveRecord {
  cpu: { usage: number };
  ram: { used: number };
  swap: { used: number };
  load: { load1: number; load5: number; load15: number };
  disk: { used: number };
  network: {
    up: number;
    down: number;
    totalUp: number;
    totalDown: number;
  };
  connections: { tcp: number; udp: number };
  gpu?: {
    count: number;
    average_usage: number;
  };
  temp?: number;
  uptime: number;
  process: number;
  message: string;
  updated_at: string;
}

export interface LiveDataSnapshot {
  online: string[];
  data: Record<string, LiveRecord>;
}

export interface PublicInfo {
  sitename: string;
  description: string;
  private_site: boolean;
  disable_password_login: boolean;
  oauth_enable: boolean;
  oauth_provider: string;
  metric_retention_days?: number;
  theme: string;
  theme_settings?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface AccountInfo {
  logged_in: boolean;
  username: string;
  uuid?: string;
  sso_type?: string;
  sso_id?: string;
  "2fa_enabled"?: boolean;
}

export interface ResolvedNodeGeo {
  uuid: string;
  lat: number;
  lng: number;
  countryCode: string;
  cityLabel: string;
  originalCity?: string;
  source: "explicit" | "ip" | "city" | "country";
  clusterKey: string;
}
