import type { PingSeries, SeriesPayload } from "../meridian/status/details";
import type { HistoryRecord, PingRecordsResponse, PingTask } from "./api";
import type { NodeBasicInfo } from "./types";

const RANGE_HOURS: Record<string, { hours: number; defaultStep: number }> = {
  "1h": { hours: 1, defaultStep: 60 },
  "6h": { hours: 6, defaultStep: 300 },
  "24h": { hours: 24, defaultStep: 600 },
  "7d": { hours: 168, defaultStep: 3600 },
  "30d": { hours: 720, defaultStep: 14400 },
};

const CLEAN_STEPS = [15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];

export function rangeToHours(range: string): number {
  return RANGE_HOURS[range]?.hours ?? 24;
}

function inferStep(timestamps: number[], fallback: number): number {
  if (timestamps.length < 3) return fallback;
  const deltas: number[] = [];
  for (let i = 1; i < timestamps.length; i++) {
    const d = timestamps[i] - timestamps[i - 1];
    if (d >= 5 && d <= 86400) deltas.push(d);
  }
  if (!deltas.length) return fallback;
  deltas.sort((a, b) => a - b);
  const med = deltas[Math.floor(deltas.length / 2)];
  for (const s of CLEAN_STEPS) {
    if (s >= med * 0.85) return s;
  }
  return CLEAN_STEPS[CLEAN_STEPS.length - 1];
}

export function buildKomariSeries(
  node: NodeBasicInfo,
  range: string,
  records: HistoryRecord[],
  pingRes: PingRecordsResponse,
  publicTasks: PingTask[],
): SeriesPayload {
  const cfg = RANGE_HOURS[range] ?? RANGE_HOURS["24h"];
  const nowSec = Math.floor(Date.now() / 1000);
  const fromSec = nowSec - cfg.hours * 3600;

  const parsed = records
    .map((r) => ({ r, ts: Math.floor(Date.parse(r.time) / 1000) }))
    .filter((x) => Number.isFinite(x.ts) && x.ts >= fromSec - 600 && x.ts <= nowSec + 120)
    .sort((a, b) => a.ts - b.ts);

  const step = inferStep(parsed.map((x) => x.ts), cfg.defaultStep);

  type Acc = {
    count: number;
    cpu: number; cpuN: number;
    mem: number; memN: number;
    swap: number; swapN: number;
    disk: number; diskN: number;
    tx: number; txN: number;
    rx: number; rxN: number;
    load1: number; load1N: number;
    load5: number; load5N: number;
    load15: number; load15N: number;
    tcp: number; tcpN: number;
    udp: number; udpN: number;
    temp: number; tempN: number;
  };

  const buckets = new Map<number, Acc>();
  for (const { r, ts } of parsed) {
    const key = Math.floor(ts / step) * step;
    let b = buckets.get(key);
    if (!b) {
      b = {
        count: 0,
        cpu: 0, cpuN: 0,
        mem: 0, memN: 0,
        swap: 0, swapN: 0,
        disk: 0, diskN: 0,
        tx: 0, txN: 0,
        rx: 0, rxN: 0,
        load1: 0, load1N: 0,
        load5: 0, load5N: 0,
        load15: 0, load15N: 0,
        tcp: 0, tcpN: 0,
        udp: 0, udpN: 0,
        temp: 0, tempN: 0,
      };
      buckets.set(key, b);
    }
    b.count++;
    if (typeof r.cpu === "number" && Number.isFinite(r.cpu)) { b.cpu += r.cpu; b.cpuN++; }
    if (typeof r.ram === "number" && Number.isFinite(r.ram)) { b.mem += r.ram; b.memN++; }
    if (typeof r.swap === "number" && Number.isFinite(r.swap)) { b.swap += r.swap; b.swapN++; }
    if (typeof r.disk === "number" && Number.isFinite(r.disk)) { b.disk += r.disk; b.diskN++; }
    const tx = r.net_out ?? r.network?.up;
    const rx = r.net_in ?? r.network?.down;
    if (typeof tx === "number" && Number.isFinite(tx)) { b.tx += tx; b.txN++; }
    if (typeof rx === "number" && Number.isFinite(rx)) { b.rx += rx; b.rxN++; }
    if (typeof r.load === "number" && Number.isFinite(r.load)) { b.load1 += r.load; b.load1N++; }
    if (typeof r.load5 === "number" && Number.isFinite(r.load5)) { b.load5 += r.load5; b.load5N++; }
    if (typeof r.load15 === "number" && Number.isFinite(r.load15)) { b.load15 += r.load15; b.load15N++; }
    if (typeof r.connections === "number" && Number.isFinite(r.connections)) { b.tcp += r.connections; b.tcpN++; }
    if (typeof r.connections_udp === "number" && Number.isFinite(r.connections_udp)) { b.udp += r.connections_udp; b.udpN++; }
    if (typeof r.temp === "number" && Number.isFinite(r.temp) && r.temp > 0) { b.temp += r.temp; b.tempN++; }
  }

  const keys = [...buckets.keys()].sort((a, b) => a - b);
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
  const temp: number[] = [];

  let hasCpu = false, hasMem = false, hasSwap = false, hasDisk = false, hasNet = false;
  let hasLoad1 = false, hasLoad5 = false, hasLoad15 = false;
  let hasTcp = false, hasUdp = false, hasTemp = false;

  for (const k of keys) {
    const b = buckets.get(k)!;
    t.push(k);
    if (b.cpuN) hasCpu = true;
    if (b.memN) hasMem = true;
    if (b.swapN && b.swap > 0) hasSwap = true;
    if (b.diskN) hasDisk = true;
    if (b.txN || b.rxN) hasNet = true;
    if (b.load1N) hasLoad1 = true;
    if (b.load5N) hasLoad5 = true;
    if (b.load15N) hasLoad15 = true;
    if (b.tcpN) hasTcp = true;
    if (b.udpN) hasUdp = true;
    if (b.tempN) hasTemp = true;

    cpu.push(b.cpuN ? b.cpu / b.cpuN : 0);
    mem.push(b.memN ? b.mem / b.memN : 0);
    swap.push(b.swapN ? b.swap / b.swapN : 0);
    disk.push(b.diskN ? b.disk / b.diskN : 0);
    tx.push(b.txN ? b.tx / b.txN : 0);
    rx.push(b.rxN ? b.rx / b.rxN : 0);
    load1.push(b.load1N ? b.load1 / b.load1N : 0);
    load5.push(b.load5N ? b.load5 / b.load5N : 0);
    load15.push(b.load15N ? b.load15 / b.load15N : 0);
    tcp.push(b.tcpN ? Math.round(b.tcp / b.tcpN) : 0);
    udp.push(b.udpN ? Math.round(b.udp / b.udpN) : 0);
    temp.push(b.tempN ? b.temp / b.tempN : 0);
  }

  const metrics: Record<string, number[]> = {};
  const charts: string[] = [];
  if (hasCpu) { metrics.cpu = cpu; charts.push("cpu"); }
  if (hasMem) {
    metrics.mem = mem;
    if (hasSwap) metrics.swap = swap;
    charts.push("memory");
  }
  if (hasDisk) { metrics.disk = disk; charts.push("disk"); }
  if (hasNet) { metrics.tx = tx; metrics.rx = rx; charts.push("network"); }
  if (hasLoad1) {
    metrics.load1 = load1;
    if (hasLoad5) metrics.load5 = load5;
    if (hasLoad15) metrics.load15 = load15;
    charts.push("load");
  }
  if (hasTcp || hasUdp) {
    metrics.tcp = tcp;
    if (hasUdp) metrics.udp = udp;
    charts.push("connections");
  }
  if (hasTemp) { metrics.temp = temp; charts.push("temperature"); }

  // Convert Komari ping records into Meridian PingSeries[]
  const taskMap = new Map<number, PingTask>();
  for (const task of [...publicTasks, ...(pingRes.tasks ?? [])]) {
    if (task && typeof task.id === "number") taskMap.set(task.id, task);
  }

  const byTask = new Map<number, { ts: number; val: number }[]>();
  for (const pr of pingRes.records ?? []) {
    const ts = Math.floor(Date.parse(pr.time) / 1000);
    if (!Number.isFinite(ts) || ts < fromSec - 600) continue;
    const list = byTask.get(pr.task_id) ?? [];
    list.push({ ts, val: pr.value });
    byTask.set(pr.task_id, list);
  }

  const ping: PingSeries[] = [];
  for (const [taskId, items] of byTask) {
    items.sort((a, b) => a.ts - b.ts);
    const task = taskMap.get(taskId);
    const every = Math.max(10, task?.interval ?? inferStep(items.map((x) => x.ts), 60));
    const bucketStep = Math.max(step, every);
    const pb = new Map<number, { sum: number; ok: number; lost: number }>();
    let totalSent = 0;
    let totalLost = 0;
    let totalMs = 0;
    let totalOk = 0;
    for (const it of items) {
      const k = Math.floor(it.ts / bucketStep) * bucketStep;
      const cur = pb.get(k) ?? { sum: 0, ok: 0, lost: 0 };
      totalSent++;
      if (it.val < 0 || !Number.isFinite(it.val)) {
        cur.lost++;
        totalLost++;
      } else {
        cur.sum += it.val;
        cur.ok++;
        totalMs += it.val;
        totalOk++;
      }
      pb.set(k, cur);
    }
    const pKeys = [...pb.keys()].sort((a, b) => a - b);
    const pt: number[] = [];
    const avg: number[] = [];
    const loss: number[] = [];
    for (const k of pKeys) {
      const c = pb.get(k)!;
      const total = c.ok + c.lost;
      pt.push(k);
      avg.push(c.ok ? c.sum / c.ok : 0);
      loss.push(total ? c.lost / total : 0);
    }
    ping.push({
      id: taskId,
      name: task?.name || `Monitor #${taskId}`,
      kind: task?.type || "icmp",
      every_secs: every,
      t: pt,
      avg,
      loss,
      sent: totalSent,
      lost: totalLost,
      avg_ms: totalOk ? totalMs / totalOk : 0,
    });
  }
  if (ping.length) charts.push("ping");

  return {
    range,
    step,
    t,
    metrics,
    totals: {
      mem: node.mem_total || 0,
      disk: node.disk_total || 0,
    },
    charts,
    ping,
  };
}
