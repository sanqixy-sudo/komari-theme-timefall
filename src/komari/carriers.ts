import type { PingRecord, PingTask } from "./api";

export const carriers = ["China Telecom", "China Unicom", "China Mobile"] as const;
const patterns = [
  /电信|電信|telecom|(?:^|[^a-z])(?:ct|ctcc|chinanet|cn2)(?![a-z])/i,
  /联通|聯通|unicom|(?:^|[^a-z])(?:cu|cucc|cuii)(?![a-z])/i,
  /移动|移動|china[ _-]*mobile|(?:^|[^a-z])(?:cm|cmcc|cmi|mobile)(?![a-z])/i,
];

export function carrierTasks(tasks: PingTask[], uuid: string) {
  const applicable = tasks.filter(task => !task.clients?.length || task.clients.includes(uuid));
  return patterns.map(pattern => applicable.find(task => pattern.test(task.name)));
}

export function pingSummary(records: PingRecord[], id: number, now = Date.now()) {
  let ok = 0, lost = 0, sum = 0;
  for (const record of records) {
    if (record.task_id !== id || !Number.isFinite(record.value)) continue;
    const time = Date.parse(record.time);
    if (!Number.isFinite(time) || time < now - 900_000 || time > now + 30_000) continue;
    if (record.value < 0) lost++;
    else { sum += record.value; ok++; }
  }
  if (!ok && !lost) return null;
  return { ms: ok ? Math.round(sum / ok) : null, loss: lost / (lost + ok) * 100 };
}
