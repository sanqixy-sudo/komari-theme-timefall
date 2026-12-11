import type { Availability } from "../meridian/status/types";
import { komariApi, type MetricSeries } from "./api";
import type { NodeBasicInfo } from "./types";

function dayKeyFromMs(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function inferIntervalSeconds(series: MetricSeries, fallbackHours: number): number {
  if (typeof series.interval_seconds === "number" && series.interval_seconds > 0) {
    return series.interval_seconds;
  }
  const deltas: number[] = [];
  for (let i = 1; i < series.points.length; i++) {
    const a = Date.parse(series.points[i - 1].time);
    const b = Date.parse(series.points[i].time);
    if (Number.isFinite(a) && Number.isFinite(b) && b > a) {
      deltas.push((b - a) / 1000);
    }
  }
  if (deltas.length) {
    deltas.sort((x, y) => x - y);
    return Math.max(60, deltas[Math.floor(deltas.length / 2)]);
  }
  return Math.max(60, Math.round((fallbackHours * 3600) / Math.max(1, series.points.length)));
}

function computeFromMetricSeries(
  series: MetricSeries,
  days30: string[],
  fallbackHours: number,
): Availability | null {
  const pts = series.points
    .map((p) => ({ ms: Date.parse(p.time), ok: p.value !== null && Number.isFinite(p.value) }))
    .filter((p) => Number.isFinite(p.ms))
    .sort((a, b) => a.ms - b.ms);

  const firstOk = pts.findIndex((p) => p.ok);
  if (firstOk < 0) return null;

  const nowMs = Date.now();
  const cutoff24 = nowMs - 86_400_000;
  const intervalSec = inferIntervalSeconds(series, fallbackHours);

  const perDay = new Map<string, { ok: number; total: number }>();
  let okAll = 0;
  let totalAll = 0;
  let ok24 = 0;
  let total24 = 0;

  for (let i = firstOk; i < pts.length; i++) {
    const p = pts[i];
    if (p.ms > nowMs + 60_000) continue;
    totalAll++;
    if (p.ok) okAll++;
    if (p.ms >= cutoff24) {
      total24++;
      if (p.ok) ok24++;
    }
    const key = dayKeyFromMs(p.ms);
    const cur = perDay.get(key) ?? { ok: 0, total: 0 };
    cur.total++;
    if (p.ok) cur.ok++;
    perDay.set(key, cur);
  }

  if (!totalAll) return null;

  const days: (number | null)[] = [];
  const down: (number | null)[] = [];
  for (const label of days30) {
    const stat = perDay.get(label);
    if (!stat || !stat.total) {
      days.push(null);
      down.push(null);
    } else {
      days.push((stat.ok / stat.total) * 100);
      const missed = stat.total - stat.ok;
      down.push(missed > 0 ? Math.max(1, Math.round((missed * intervalSec) / 60)) : 0);
    }
  }

  return {
    h24: total24 > 0 ? (ok24 / total24) * 100 : null,
    d30: (okAll / totalAll) * 100,
    days,
    down,
  };
}

export async function fetchFleetAvailability(
  nodes: NodeBasicInfo[],
  days30: string[],
  retentionDays?: number,
): Promise<Map<string, Availability>> {
  const result = new Map<string, Availability>();
  if (!nodes.length) return result;

  const uuids = nodes.map((n) => n.uuid);
  const effectiveDays = Math.min(30, Math.max(1, retentionDays && retentionDays > 0 ? retentionDays : 30));
  const hours = effectiveDays * 24;

  // Query Komari's unified metric engine across all nodes in a single RPC call.
  let response = await komariApi.queryMetrics({
    metric_keys: ["cpu.usage"],
    entity_ids: uuids,
    hours,
    max_points: 360,
    aggregation: "avg",
    fill_empty: true,
  });

  if (!response?.series?.length) {
    response = await komariApi.queryMetrics({
      metric_keys: ["cpu"],
      entity_ids: uuids,
      hours,
      max_points: 360,
      aggregation: "avg",
      fill_empty: true,
    });
  }

  if (response?.series?.length) {
    for (const s of response.series) {
      if (!s.entity_id || !Array.isArray(s.points) || !s.points.length) continue;
      const avail = computeFromMetricSeries(s, days30, hours);
      if (avail) result.set(s.entity_id, avail);
    }
    if (result.size > 0) return result;
  }

  // Fallback for older Komari versions without public:queryMetrics: derive 24h availability from /api/records/load.
  const queue = [...nodes];
  const nowSec = Math.floor(Date.now() / 1000);
  const slotSec = 300;
  const fromSec = nowSec - 86400;
  const todayKey = days30[days30.length - 1];

  const worker = async () => {
    for (let node = queue.shift(); node; node = queue.shift()) {
      try {
        const rows = await komariApi.getHistory(node.uuid, 24, "cpu");
        const slots = new Set<number>();
        let earliest = Infinity;
        for (const r of rows) {
          const ts = Math.floor(Date.parse(r.time) / 1000);
          if (!Number.isFinite(ts) || ts < fromSec || ts > nowSec + 60) continue;
          const k = Math.floor(ts / slotSec) * slotSec;
          slots.add(k);
          if (k < earliest) earliest = k;
        }
        if (!slots.size || !Number.isFinite(earliest)) continue;
        const expected = Math.max(1, Math.floor((nowSec - earliest) / slotSec) + 1);
        const pct = Math.min(100, (slots.size / expected) * 100);
        const missedMin = Math.max(0, Math.round(((expected - slots.size) * slotSec) / 60));
        result.set(node.uuid, {
          h24: pct,
          d30: pct,
          days: days30.map((d) => (d === todayKey ? pct : null)),
          down: days30.map((d) => (d === todayKey ? missedMin : null)),
        });
      } catch {
        // ignore individual node history failures
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(queue.length, 4) }, worker));
  return result;
}
