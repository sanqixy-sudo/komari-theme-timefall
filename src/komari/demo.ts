import type { PingSeries, SeriesPayload } from "../meridian/status/details";
import type { StatusEvent } from "../meridian/status/types";
import type { LiveRecord, NodeBasicInfo, PublicInfo } from "./types";
import type { HistoryRecord } from "./api";
import { nodeId } from "./status";

interface DemoSpec {
  name: string;
  region: string;
  os: string;
  kernel: string;
  cpu: string;
  cores: number;
  memGiB: number;
  swapGiB: number;
  diskGiB: number;
  virt: string;
  group: string;
  expires: string;
}

const specs: DemoSpec[] = [
  { name: "Tokyo Edge 01", region: "JP", os: "Debian GNU/Linux 12 (bookworm)", kernel: "6.1.0-26-amd64", cpu: "AMD EPYC 7B13 64-Core Processor", cores: 4, memGiB: 8, swapGiB: 2, diskGiB: 80, virt: "kvm", group: "Asia Pacific", expires: "2027-06-15" },
  { name: "Tokyo Edge 02", region: "JP", os: "Ubuntu 24.04.1 LTS", kernel: "6.8.0-49-generic", cpu: "AMD EPYC 9654 96-Core Processor", cores: 4, memGiB: 8, swapGiB: 2, diskGiB: 80, virt: "kvm", group: "Asia Pacific", expires: "2027-08-01" },
  { name: "Osaka Relay", region: "JP", os: "Alpine Linux v3.20", kernel: "6.6.58-0-virt", cpu: "Intel Xeon Platinum 8375C", cores: 2, memGiB: 4, swapGiB: 1, diskGiB: 40, virt: "kvm", group: "Asia Pacific", expires: "2027-03-20" },
  { name: "Frankfurt Edge", region: "DE", os: "Debian GNU/Linux 12 (bookworm)", kernel: "6.1.0-26-amd64", cpu: "AMD EPYC 7543P 32-Core Processor", cores: 4, memGiB: 8, swapGiB: 2, diskGiB: 120, virt: "kvm", group: "Europe", expires: "2027-05-10" },
  { name: "Berlin Relay", region: "DE", os: "Rocky Linux 9.4", kernel: "5.14.0-427.el9.x86_64", cpu: "Intel Xeon Gold 6338", cores: 2, memGiB: 4, swapGiB: 2, diskGiB: 60, virt: "kvm", group: "Europe", expires: "2027-04-12" },
  { name: "Hong Kong Edge 01", region: "HK", os: "Ubuntu 24.04.1 LTS", kernel: "6.8.0-49-generic", cpu: "AMD EPYC 7763 64-Core Processor", cores: 4, memGiB: 8, swapGiB: 2, diskGiB: 80, virt: "kvm", group: "Asia Pacific", expires: "2027-02-28" },
  { name: "Hong Kong Edge 02", region: "HK", os: "Debian GNU/Linux 12 (bookworm)", kernel: "6.1.0-26-amd64", cpu: "AMD EPYC 7763 64-Core Processor", cores: 4, memGiB: 8, swapGiB: 2, diskGiB: 80, virt: "kvm", group: "Asia Pacific", expires: "2027-01-04" },
  { name: "Los Angeles Edge", region: "US", os: "AlmaLinux 9.4", kernel: "5.14.0-427.el9.x86_64", cpu: "AMD EPYC 9354P 32-Core Processor", cores: 8, memGiB: 16, swapGiB: 4, diskGiB: 160, virt: "kvm", group: "North America", expires: "2027-09-30" },
  { name: "New York Relay", region: "US", os: "Arch Linux", kernel: "6.11.6-arch1-1", cpu: "Intel Xeon Silver 4314", cores: 4, memGiB: 8, swapGiB: 2, diskGiB: 100, virt: "kvm", group: "North America", expires: "2027-07-18" },
  { name: "Singapore Edge", region: "SG", os: "Ubuntu 24.04.1 LTS", kernel: "6.8.0-49-generic", cpu: "AMD EPYC 7B13 64-Core Processor", cores: 4, memGiB: 8, swapGiB: 2, diskGiB: 80, virt: "kvm", group: "Asia Pacific", expires: "2027-05-22" },
  { name: "Sydney Relay", region: "AU", os: "Fedora Linux 41", kernel: "6.11.5-300.fc41.x86_64", cpu: "AMD EPYC 7713 64-Core Processor", cores: 2, memGiB: 4, swapGiB: 1, diskGiB: 60, virt: "kvm", group: "Oceania", expires: "2027-06-01" },
  { name: "London Relay", region: "GB", os: "Debian GNU/Linux 12 (bookworm)", kernel: "6.1.0-26-amd64", cpu: "Intel Xeon Platinum 8375C", cores: 4, memGiB: 8, swapGiB: 2, diskGiB: 80, virt: "kvm", group: "Europe", expires: "2027-11-11" },
];

const GiB = 2 ** 30;

export const demoInfo: PublicInfo = {
  sitename: "TIMEFALL",
  description: "Komari theme preview",
  private_site: false,
  disable_password_login: false,
  oauth_enable: false,
  oauth_provider: "",
  theme: "Timefall",
  theme_settings: { weather: "rain", hub_location: "52.3676,4.9041" },
};

export const demoNodes: NodeBasicInfo[] = specs.map((spec, index) => ({
  uuid: `demo-${index + 1}`,
  name: spec.name,
  region: spec.region,
  cpu_name: spec.cpu,
  virtualization: spec.virt,
  arch: "amd64",
  cpu_cores: spec.cores,
  os: spec.os,
  kernel_version: spec.kernel,
  gpu_name: "",
  mem_total: spec.memGiB * GiB,
  swap_total: spec.swapGiB * GiB,
  disk_total: spec.diskGiB * GiB,
  version: "1.5.11",
  weight: index,
  price: 0,
  tags: "",
  billing_cycle: 30,
  currency: "USD",
  group: spec.group,
  traffic_limit: 1000 * GiB,
  traffic_limit_type: "sum",
  expired_at: `${spec.expires}T00:00:00Z`,
  created_at: "",
  updated_at: "",
}));

function sample(index: number, timestamp: number): LiveRecord {
  const spec = specs[Math.max(0, index)] ?? specs[0];
  const phase = timestamp / 42000 + index * 2;
  const wave = (1 + Math.sin(phase) * Math.cos(phase / 3.7)) / 2;
  const slow = (1 + Math.sin(timestamp / 360000 + index)) / 2;
  return {
    cpu: { usage: 13 + wave * 28 + slow * 9 },
    ram: { used: Math.round((0.28 + 0.24 * wave + 0.08 * slow) * spec.memGiB * GiB) },
    swap: { used: Math.round((0.06 + 0.04 * slow) * spec.swapGiB * GiB) },
    disk: { used: Math.round((0.22 + (index % 5) * 0.07) * spec.diskGiB * GiB) },
    load: {
      load1: Number((0.25 + wave * 1.3).toFixed(2)),
      load5: Number((0.22 + wave * 0.95).toFixed(2)),
      load15: Number((0.18 + slow * 0.65).toFixed(2)),
    },
    network: {
      up: Math.round((31 + index * 16) * 1024 * (0.4 + wave * wave * 3)),
      down: Math.round((39 + index * 20) * 1024 * (0.5 + wave * 2)),
      totalUp: (19 + index * 8) * GiB,
      totalDown: (25 + index * 4) * GiB,
    },
    connections: { tcp: Math.round(28 + index * 7 + wave * 22), udp: Math.round(4 + wave * 9) },
    uptime: 700000 + index * 9700,
    process: 64 + index * 3,
    message: "",
    updated_at: new Date(timestamp).toISOString(),
  };
}

export function demoSnapshot() {
  return {
    online: demoNodes.filter((_, index) => index !== 6).map(node => node.uuid),
    data: Object.fromEntries(demoNodes.map((node, index) => [node.uuid, sample(index, Date.now())])),
  };
}

export function demoEvents(): StatusEvent[] {
  const nowSec = Math.floor(Date.now() / 1000);
  const hk2 = nodeId("demo-7");
  const fra = nodeId("demo-4");
  const la = nodeId("demo-8");
  return [
    { t: nowSec - 52 * 60, server_id: hk2, kind: "offline", message: "" },
    { t: nowSec - 3 * 3600 - 14 * 60, server_id: fra, kind: "online", message: "" },
    { t: nowSec - 3 * 3600 - 21 * 60, server_id: fra, kind: "offline", message: "" },
    { t: nowSec - 19 * 3600, server_id: la, kind: "online", message: "" },
    { t: nowSec - 19 * 3600 - 4 * 60, server_id: la, kind: "offline", message: "" },
  ];
}

export function demoHistory(uuid: string, hours: number): HistoryRecord[] {
  const index = demoNodes.findIndex(node => node.uuid === uuid);
  const now = Date.now();
  const count = 150;
  return Array.from({ length: count }, (_, i) => {
    const record = sample(index, now - (count - i) * hours * 3600000 / count);
    return {
      time: record.updated_at,
      cpu: record.cpu.usage,
      ram: record.ram.used,
      swap: record.swap.used,
      disk: record.disk.used,
      load: record.load.load1,
      load5: record.load.load5,
      load15: record.load.load15,
      net_out: record.network.up,
      net_in: record.network.down,
      connections: record.connections.tcp,
      connections_udp: record.connections.udp,
    };
  });
}

const DEMO_RANGES: Record<string, { span: number; step: number }> = {
  "1h": { span: 3600, step: 60 },
  "6h": { span: 6 * 3600, step: 300 },
  "24h": { span: 86400, step: 600 },
  "7d": { span: 7 * 86400, step: 3600 },
  "30d": { span: 30 * 86400, step: 14400 },
};

export function demoSeries(uuid: string, range: string): SeriesPayload {
  const index = Math.max(0, demoNodes.findIndex(node => node.uuid === uuid));
  const node = demoNodes[index] ?? demoNodes[0];
  const cfg = DEMO_RANGES[range] ?? DEMO_RANGES["24h"];
  const nowSec = Math.floor(Date.now() / 1000);
  const alignedEnd = Math.floor(nowSec / cfg.step) * cfg.step;
  const count = Math.floor(cfg.span / cfg.step);
  const isOffline = index === 6;

  const t: number[] = [];
  const cpu: number[] = [];
  const mem: number[] = [];
  const swap: number[] = [];
  const disk: number[] = [];
  const tx: number[] = [];
  const rx: number[] = [];
  const load1: number[] = [];
  const load5: number[] = [];
  const load15: number[] = [];
  const tcp: number[] = [];
  const udp: number[] = [];

  for (let i = 0; i <= count; i++) {
    const ts = alignedEnd - (count - i) * cfg.step;
    if (isOffline && ts > nowSec - 52 * 60) continue;
    const rec = sample(index, ts * 1000);
    t.push(ts);
    cpu.push(rec.cpu.usage);
    mem.push(rec.ram.used);
    swap.push(rec.swap.used);
    disk.push(rec.disk.used);
    tx.push(rec.network.up);
    rx.push(rec.network.down);
    load1.push(rec.load.load1);
    load5.push(rec.load.load5);
    load15.push(rec.load.load15);
    tcp.push(rec.connections.tcp);
    udp.push(rec.connections.udp);
  }

  const monitors = [
    { id: 1, name: "Cloudflare 1.1.1.1", base: 2.4 + (index % 4) * 1.8 },
    { id: 2, name: "Tokyo IX", base: index < 3 ? 3.1 : 86 + (index % 5) * 14 },
    { id: 3, name: "Frankfurt DE-CIX", base: index === 3 || index === 4 ? 4.2 : 138 + (index % 4) * 11 },
  ];

  const ping: PingSeries[] = monitors.map((m, mi) => {
    const pt: number[] = [];
    const avg: number[] = [];
    const loss: number[] = [];
    let sent = 0;
    let lost = 0;
    let sumMs = 0;
    let ok = 0;
    for (let i = 0; i < t.length; i++) {
      const ts = t[i];
      const jitter = Math.sin(ts / 900 + mi * 1.7 + index) * (m.base * 0.08) + Math.cos(ts / 270 + mi) * 0.9;
      const spike = ((i + index * 3 + mi * 7) % 37 === 0) ? m.base * 0.25 : 0;
      const hasLoss = (mi === 2 && (i + index) % 29 === 0) ? 0.25 : 0;
      const val = Math.max(0.8, m.base + jitter + spike);
      pt.push(ts);
      avg.push(Number(val.toFixed(1)));
      loss.push(hasLoss);
      sent += 4;
      if (hasLoss > 0) lost += 1;
      sumMs += val * (4 - (hasLoss > 0 ? 1 : 0));
      ok += 4 - (hasLoss > 0 ? 1 : 0);
    }
    return {
      id: m.id,
      name: m.name,
      kind: "icmp",
      every_secs: Math.max(60, cfg.step),
      t: pt,
      avg,
      loss,
      sent,
      lost,
      avg_ms: ok ? sumMs / ok : 0,
    };
  });

  return {
    range,
    step: cfg.step,
    t,
    metrics: { cpu, mem, swap, disk, tx, rx, load1, load5, load15, tcp, udp },
    totals: { mem: node.mem_total, disk: node.disk_total },
    charts: ["cpu", "memory", "disk", "network", "load", "connections", "ping"],
    ping,
  };
}
