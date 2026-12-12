import { t, tCount } from "./meridian/i18n";
import { dayLevel, downText } from "./meridian/status/avail";
import { FlowChart, figure, motion, readColors, rsplit } from "./meridian/status/chart";
import { clearChartPointer } from "./meridian/status/chartPointer";
import { ServerHistory, type SeriesPayload, serverHistory } from "./meridian/status/details";
import { $, $$, append, clear, h, icon, setText } from "./meridian/status/dom";
import {
  availText,
  bparts,
  clamp,
  dayLabel,
  daysTo,
  daysUntil,
  diskSev,
  dur,
  hm,
  inDays,
  isoLong,
  isoMD,
  loadSev,
  now,
  pctText,
  placeOf,
  severity,
  size,
} from "./meridian/status/fmt";
import { osBadge, virtName } from "./meridian/status/os";
import { getServerLiveSeries } from "./meridian/status/stranding";
import type { StatusPayload, StatusServer } from "./meridian/status/types";
import { getNodeMeta } from "./komari/status";

const LIVE_SPAN = 1800;

interface DrawerState {
  sid: number;
  charts: FlowChart[];
  up: HTMLElement;
  down: HTMLElement;
  secs: Record<string, HTMLElement>;
  hist: ServerHistory | null;
  os: string;
}

let D: DrawerState | null = null;
let lastPayload: StatusPayload | null = null;
let loadSeriesFn: (sid: number, range: string) => Promise<SeriesPayload | null> = async () => null;
let toastTimer = 0;

export function toast(msg: string, warn = false) {
  const el = $("#toast");
  if (!el) return;
  clear(el).append(icon(warn ? "alert" : "check", "sm"), msg);
  el.classList.toggle("warn", warn);
  el.classList.add("on");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove("on"), 2600);
}

function kv(label: string, value: Node | string, cls?: string) {
  return h("div.kv", h("small", label), value instanceof Node ? value : h("b", { cls }, value ?? "—"));
}

function unitB(v: number) {
  const b = h("b");
  const [n, u] = bparts(v);
  b.textContent = n;
  if (u) b.append(h("span.unit", u));
  return b;
}

function usedOf(used: number | undefined, total: number | undefined): string {
  if (!total) return "";
  const [u, uu] = bparts(used || 0);
  const [tot, tu] = bparts(total);
  return uu === tu ? `${u} / ${tot} ${tu}` : `${u} ${uu} / ${tot} ${tu}`;
}

function loadOf(sv: StatusServer): string {
  const l = sv.sys?.load;
  return l ? l.map((x) => x.toFixed(2)).join(" · ") : "";
}

function upSecs(y: NonNullable<StatusServer["sys"]>): number {
  return y.booted ? Math.max(0, now() - y.booted) : y.uptime;
}

function expiryDays(sv: StatusServer): number | null {
  return sv.expires ? daysTo(sv.expires) : null;
}

function expirySev(d: number | null): string | undefined {
  if (d == null) return undefined;
  return d <= 3 ? "crit" : d <= 14 ? "warn" : undefined;
}

function expiryText(sv: StatusServer): string {
  const d = expiryDays(sv);
  return d == null ? "" : inDays(d);
}

function ipChips(addrs: string[]) {
  return addrs.map((addr) => {
    const b = h("button.ip", { type: "button", title: t("Click to copy") }, addr);
    b.addEventListener("click", () => {
      void navigator.clipboard?.writeText(addr).then(
        () => toast(t("Copied {addr}", { addr })),
        () => toast(addr),
      );
    });
    return b;
  });
}

function buildDrawer(sv: StatusServer): DrawerState {
  readColors();
  const body = clear($("#dBody"));
  const d: DrawerState = {
    sid: sv.id,
    charts: [],
    up: h("span.v"),
    down: h("span.v"),
    secs: {},
    hist: null,
    os: "\u0000",
  };

  const cv = h("canvas", {
    role: "img",
    "aria-label": t("Throughput of {name}, last 30 minutes", { name: sv.name }),
  }) as HTMLCanvasElement;
  body.append(
    h(
      "section.d-sec",
      h("h4", t("Throughput now"), h("span.aside", t("last 30 minutes"))),
      h(
        "div.dirs",
        h("div.dir", h("span.k", icon("up", "sm"), t("Sending")), d.up),
        h("div.dir", h("span.k", icon("down", "sm"), t("Receiving")), d.down),
      ),
      h("div.d-chart", cv),
    ),
  );
  d.charts.push(
    new FlowChart(cv, {
      data: () => ({
        pts: getServerLiveSeries(sv.id).map(([ts, up, dn]) => [ts, up + dn] as [number, number]),
        live: true,
        span: LIVE_SPAN,
      }),
      minY: 8 * 1024,
      pad: [18, 6, 22, 2],
    }),
  );

  ["addrs", "res", "hist", "host", "bw", "avail", "events"].forEach((k, i) => {
    if (k === "hist") {
      d.hist = serverHistory(sv.id, sv.name, i + 1, (range) => loadSeriesFn(sv.id, range));
      body.append(d.hist.el);
      return;
    }
    d.secs[k] = h("section.d-sec", { style: { "--i": String(i + 1) } });
    body.append(d.secs[k]);
  });

  setText($("#dFlag"), String(sv.cc || "").toUpperCase() || "—");
  return d;
}

export function isDrawerOpen(): boolean {
  return D !== null;
}

export function openDrawer(sid: number) {
  const sv = lastPayload?.servers.find((x) => x.id === sid);
  if (!sv) return;
  if (D && D.sid === sv.id) return;
  closeDrawer(true);
  clearChartPointer();
  D = buildDrawer(sv);
  const dr = $("#drawer");
  dr.setAttribute("aria-hidden", "false");
  document.documentElement.classList.add("drawer-open");
  requestAnimationFrame(() => {
    dr.classList.add("open");
    window.setTimeout(() => ($(".d-head [data-close]", dr) as HTMLElement | null)?.focus({ preventScroll: true }), 60);
  });
  updateDrawer();
}

export function closeDrawer(immediate = false) {
  if (!D) return;
  const dr = $("#drawer");
  const old = D;
  D = null;
  dr.classList.remove("open");
  dr.setAttribute("aria-hidden", "true");
  document.documentElement.classList.remove("drawer-open");
  clearChartPointer();
  const done = () => {
    old.charts.forEach((c) => c.destroy());
    old.hist?.destroy();
    if (!D) clear($("#dBody"));
  };
  if (immediate || motion.reduced) done();
  else window.setTimeout(done, 460);
}

export function refreshDrawerLang() {
  if (!D) return;
  const sid = D.sid;
  closeDrawer(true);
  openDrawer(sid);
}

export function syncDrawerPayload(payload: StatusPayload | null) {
  lastPayload = payload;
  if (D) updateDrawer();
}

export function updateDrawer() {
  if (!D || !lastPayload) return;
  const sv = lastPayload.servers.find((x) => x.id === D!.sid);
  if (!sv) {
    closeDrawer();
    return;
  }
  const R = D.secs;
  setText($("#dTitle"), sv.name);
  if (D.os !== (sv.host?.os || "")) {
    D.os = sv.host?.os || "";
    const slot = clear($("#dOS"));
    if (sv.host?.os) slot.append(osBadge(sv.host.os));
    slot.classList.toggle("hidden", !sv.host?.os);
  }
  const where = sv.loc
    ? `${placeOf(sv.city, sv.cc)} (${Math.abs(sv.loc[0]).toFixed(1)}°${sv.loc[0] >= 0 ? "N" : "S"} ${Math.abs(sv.loc[1]).toFixed(1)}°${sv.loc[1] >= 0 ? "E" : "W"}${sv.approx ? t(", approximate") : ""})`
    : placeOf(sv.city, sv.cc);
  setText(
    $("#dSub"),
    [
      sv.online
        ? sv.since
          ? t("Online for {dur}", { dur: dur(now() - sv.since) })
          : t("Online")
        : sv.since
          ? t("Offline for {dur}", { dur: dur(now() - sv.since) })
          : t("Offline"),
      where,
    ]
      .filter(Boolean)
      .join(" · "),
  );

  figure(D.up, sv.speed?.up || 0, rsplit);
  figure(D.down, sv.speed?.down || 0, rsplit);
  D.charts.forEach((c) => { c.dirty = true; });

  // IP addresses
  clear(R.addrs).classList.toggle("hidden", !sv.addrs?.length);
  if (sv.addrs?.length) {
    R.addrs.append(h("h4", t("IP addresses"), h("span.aside", t("click one to copy it"))), h("div.ips", ipChips(sv.addrs)));
  }

  // Resources
  clear(R.res).append(h("h4", t("Resources")));
  if (sv.sys) {
    const y = sv.sys;
    const gauge = (ic: string, label: string, pct: number, sev: string, detail: string) =>
      h(
        "div.gauge",
        h("div.g-top", h("span", icon(ic, "sm"), label), h("b", pctText(pct, 0))),
        h("div.meter", { cls: sev }, h("i", { style: { width: clamp(pct || 0, 0, 100) + "%" } })),
        h("small", detail),
      );
    R.res.append(
      h(
        "div.gauges",
        gauge("cpu", t("CPU"), y.cpu, loadSev(y.cpu), loadOf(sv) || (y.cores ? tCount(y.cores, "{n} core", "{n} cores") : "—")),
        gauge("mem", t("Memory"), y.mem, loadSev(y.mem), usedOf(y.mem_used, y.mem_total) || t("in use")),
        gauge("db", t("Disk"), y.disk, diskSev(y.disk), usedOf(y.disk_used, y.disk_total) || t("in use")),
      ),
      h(
        "div.kv-grid",
        kv(t("Running for"), dur(upSecs(y))),
        kv(t("Connections"), y.tcp != null ? `TCP ${y.tcp} · UDP ${y.udp ?? 0}` : "—"),
        kv(t("Swap"), y.swap_total ? usedOf(y.swap_used, y.swap_total) : t("none")),
      ),
    );
  } else {
    R.res.append(h("div.hint", icon("server", "sm"), sv.online ? t("No resource data yet") : t("Offline, so not reporting")));
  }

  // System
  const x = sv.host;
  const meta = getNodeMeta(sv.id);
  clear(R.host).classList.toggle("hidden", !x && !meta?.gpu && !meta?.remark);
  if (x || meta?.gpu || meta?.remark) {
    append(R.host, [
      h("h4", t("System")),
      x
        ? h(
            "div.kv-grid",
            kv(t("Operating system"), h("b.os-line", osBadge(x.os, "sm", true), h("span", x.os || "—"))),
            kv(t("Architecture"), x.arch || "—"),
            kv(t("Cores"), x.cores ? String(x.cores) : "—"),
          )
        : null,
      x
        ? h(
            "div.kv-grid",
            kv(t("Runs in"), virtName(x.virt) || "—"),
            kv(t("Kernel"), x.kernel || "—"),
            kv(t("Running for"), sv.sys ? dur(upSecs(sv.sys)) : "—"),
          )
        : null,
      x?.cpu ? h("div.kv-grid.one", kv(t("Processor"), x.cpu)) : null,
      meta?.gpu ? h("div.kv-grid.one", kv(t("GPU"), meta.gpu)) : null,
      x
        ? h(
            "div.kv-grid",
            kv(t("Memory"), unitB(sv.sys?.mem_total || x.mem || 0)),
            kv(t("Disk"), unitB(sv.sys?.disk_total || x.disk || 0)),
            kv(
              t("Paid until"),
              sv.expires ? `${isoLong(sv.expires)} · ${expiryText(sv)}` : t("not set"),
              expirySev(expiryDays(sv)),
            ),
          )
        : null,
      meta?.group || meta?.tags
        ? h(
            "div.kv-grid.two",
            meta.group ? kv(t("Group"), meta.group) : null,
            meta.tags ? kv(t("Tags"), meta.tags) : null,
          )
        : null,
      meta?.remark ? h("div.kv-grid.one", kv(t("Note"), meta.remark)) : null,
    ]);
  }

  // Bandwidth / Traffic
  const c = sv.cycle;
  const counts: Record<string, string> = {
    both: "sent and received",
    up: "sent only",
    down: "received only",
    max: "the larger direction",
  };
  clear(R.bw).classList.toggle("hidden", !(sv.bandwidth || c));
  if (sv.bandwidth) {
    const b = sv.bandwidth;
    const pct = b.limit > 0 ? (b.used / b.limit) * 100 : 0;
    const big = h("span.value");
    const [bv, bu] = bparts(b.used);
    big.textContent = bv;
    if (bu) big.append(h("span.unit", bu));
    append(R.bw, [
      h("h4", t("Monthly bandwidth"), h("span.aside", b.reset_day ? t("resets on day {day} of each month", { day: b.reset_day }) : "")),
      h("div.quota-big", big, h("span.of", t("of {limit} · {pct} used", { limit: size(b.limit), pct: pctText(pct) }))),
      h("div.meter.lg", { cls: severity(pct) }, h("i", { style: { width: clamp(pct, 0, 100) + "%" } })),
      h(
        "div.kv-grid",
        kv(t("Left"), unitB(Math.max(0, b.limit - b.used))),
        kv(t("Next reset"), b.next_reset ? `${inDays(daysUntil(b.next_reset))}` : "—"),
        kv(t("Counts"), t(counts[b.mode || "both"] || "sent and received")),
      ),
      c ? h("div.kv-grid.two", kv(t("Sent"), unitB(c.up)), kv(t("Received"), unitB(c.down))) : null,
    ]);
  } else if (c) {
    R.bw.append(
      h("h4", t("Reported traffic")),
      h("div.kv-grid.two", kv(t("Sent"), unitB(c.up)), kv(t("Received"), unitB(c.down))),
    );
  }

  // Availability
  const av = sv.availability;
  clear(R.avail).append(h("h4", t("Availability")));
  R.avail.append(
    h(
      "div.kv-grid",
      kv(t("Last 24 h"), availText(av?.h24)),
      kv(t("Last 30 days"), availText(av?.d30)),
      kv(t("Now"), sv.online ? t("Online") : t("Offline"), sv.online ? undefined : "crit"),
    ),
  );
  if (av?.days?.length) {
    const strip = h("div.strip", { role: "img", "aria-label": t("Availability per day, last 30 days") });
    av.days.forEach((v, i) =>
      strip.append(
        h("i", {
          cls: dayLevel(av.down?.[i]),
          style: { "--i": String(i) },
          title: `${isoMD(lastPayload!.days[i])} · ${v == null ? t("no data") : `${t("up {pct}", { pct: pctText(v, 2) })} · ${downText(av.down?.[i])}`}`,
        }),
      ),
    );
    R.avail.append(strip, h("div.strip-foot", h("span", isoMD(lastPayload.days[0])), h("span", t("Today"))));
  }

  // Recent events for this server
  const evs = (lastPayload.events || []).filter((e) => e.server_id === sv.id).slice(0, 12);
  clear(R.events).append(h("h4", t("Recent events"), h("span.aside", evs.length ? String(evs.length) : "")));
  if (!evs.length) {
    R.events.append(h("div.muted", t("No status changes observed.")));
  } else {
    evs.forEach((e) => {
      const off = e.kind === "offline";
      R.events.append(
        h(
          "div.ev",
          { cls: off ? "crit" : "good" },
          h("span.e-ic", icon(off ? "power" : "check")),
          h("div.e-t", off ? t("Went offline") : t("Back online"), e.message ? h("small", e.message) : null),
          h("time", `${dayLabel(e.t)} ${hm(e.t)}`),
        ),
      );
    });
  }
}

export function initDrawer(loader: (sid: number, range: string) => Promise<SeriesPayload | null>) {
  loadSeriesFn = loader;
  readColors();
  const dr = $("#drawer");
  if (!dr) return;
  dr.addEventListener("click", (e) => {
    if ((e.target as Element).closest("[data-close]")) {
      e.preventDefault();
      closeDrawer();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && D && !document.querySelector("dialog[open]")) {
      e.preventDefault();
      e.stopPropagation();
      closeDrawer();
      return;
    }
    if (e.key === "Tab" && D) {
      const f = $$("a[href], button:not([disabled]), input, select, [tabindex='0']", $(".panel-d", dr)).filter(
        (x) => (x as HTMLElement).offsetParent,
      );
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) {
        e.preventDefault();
        (f[f.length - 1] as HTMLElement).focus();
      } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
        e.preventDefault();
        (f[0] as HTMLElement).focus();
      }
    }
  });
}
