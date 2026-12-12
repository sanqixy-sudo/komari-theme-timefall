import { t } from "./meridian/i18n";
import { h } from "./meridian/status/dom";
import { komariApi, type PingRecord, type PingTask } from "./komari/api";
import { carriers, carrierTasks, pingSummary } from "./komari/carriers";

const ttl = 60_000;
type Entry<T> = { until: number; promise: Promise<T> };

export function cardPings() {
  let tasks: Entry<PingTask[]> | undefined;
  const byTask = new Map<number, Entry<Map<string, PingRecord[]> | null>>();
  const byNode = new Map<string, Entry<PingRecord[]>>();
  const visible = new Set<HTMLElement>();
  let epoch = 0;
  let busy = false;

  function cached<K,T>(cache: Map<K, Entry<T>>, key: K, get: () => Promise<T>) {
    let entry = cache.get(key);
    if (!entry || entry.until <= Date.now()) {
      entry = { until: Date.now() + ttl, promise: get() };
      cache.set(key, entry);
    }
    return entry.promise;
  }

  async function records(task: PingTask, uuid: string) {
    const map = await cached(byTask, task.id, async () => {
      const result = await komariApi.getPingRecords(undefined, 1, task.id);
      const grouped = new Map<string, PingRecord[]>();
      for (const r of result.records) {
        if (!r.client || r.task_id !== task.id) continue;
        const rows = grouped.get(r.client) ?? [];
        rows.push(r);
        grouped.set(r.client, rows);
      }
      return grouped.size ? grouped : null;
    });
    if (map) return map.get(uuid) ?? [];
    // Older backends only support querying by node. Share that response across carriers.
    return cached(byNode, uuid, async () => (await komariApi.getPingRecords(uuid, 1)).records);
  }

  async function fill(slot: HTMLElement, list: PingTask[], version: number) {
    const uuid = slot.dataset.uuid!;
    const matches = carrierTasks(list, uuid);
    const parts = [];
    if (matches.some(Boolean)) {
      for (const [i, task] of matches.entries()) {
        if (epoch !== version || !visible.has(slot)) return;
        const sample = task && pingSummary(await records(task, uuid), task.id);
        const latency = !sample ? "—" : sample.ms === null ? t("Timeout") : sample.ms + " ms";
        const loss = sample ? Number(sample.loss.toFixed(1)) + "%" : "—";
        const level = !sample ? "" : sample.loss >= 5 || (sample.ms ?? 0) >= 300 ? "crit"
          : sample.loss > 0 || (sample.ms ?? 0) >= 200 ? "warn" : "good";
        const label = t(carriers[i]);
        parts.push(h("div", { "data-level": level, title: [task?.name, t("Latency and loss · 15 min")].filter(Boolean).join(" · ") },
          h("span", label), h("b", latency, h("em", loss))));
      }
    }
    if (version !== epoch || !slot.isConnected) return;
    slot.replaceChildren(...parts);
    slot.hidden = !parts.length;
    slot.dataset.next = String(Date.now() + ttl);
  }

  async function refresh() {
    if (busy || document.hidden || !visible.size) return;
    const pending = [...visible].filter(s => Number(s.dataset.next || 0) <= Date.now());
    if (!pending.length) return;
    busy = true;
    const version = epoch;
    try {
      if (!tasks || tasks.until <= Date.now()) {
        tasks = { until: Date.now() + ttl, promise: komariApi.getPublicPingTasks() };
      }
      const list = await tasks.promise;
      const worker = async () => {
        while (pending.length && epoch === version && !document.hidden) {
          const slot = pending.shift()!;
          if (visible.has(slot)) await fill(slot, list, version);
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    } finally {
      busy = false;
    }
  }

  const observer = new IntersectionObserver(entries => {
    for (const e of entries) {
      const slot = e.target.querySelector<HTMLElement>(".sd-carriers");
      if (!slot) continue;
      if (e.isIntersecting && slot.isConnected) visible.add(slot);
      else visible.delete(slot);
    }
    void refresh();
  }, { rootMargin: "300px" });

  function reset() {
    epoch++;
    observer.disconnect();
    visible.clear();
  }
  return {
    track(root: HTMLElement) {
      reset();
      for (const card of root.querySelectorAll(".sd-srv-card")) observer.observe(card);
    },
    refresh, reset,
  };
}
