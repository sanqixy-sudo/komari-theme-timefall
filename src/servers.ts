import { cardPings } from "./cardPing";
import { t, tCount } from "./meridian/i18n";
import { clear, h } from "./meridian/status/dom";
import { bparts, bytes, clamp, daysTo, dur, inDays, pctText, placeOf, rate } from "./meridian/status/fmt";
import { osBadge, virtName } from "./meridian/status/os";
import type { StatusPayload, StatusServer } from "./meridian/status/types";
import { getNodeMeta, getWarnThreshold } from "./komari/status";

type StatusFilter = "all" | "online" | "offline" | "warn";
type ViewMode = "cards" | "list";

const VIEW_KEY = "timefall.srvView";

function readView(): ViewMode | null {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === "list" || v === "cards" ? v : null;
  } catch {
    return null;
  }
}

function writeView(mode: ViewMode) {
  try {
    localStorage.setItem(VIEW_KEY, mode);
  } catch {
    /* ignore */
  }
}

function usedCompact(used: number | undefined, total: number | undefined): string {
  if (!total) return "";
  const [u, uu] = bparts(used || 0);
  const [tot, tu] = bparts(total);
  return uu === tu ? `${u} / ${tot} ${tu}` : `${u} ${uu} / ${tot} ${tu}`;
}

function barLevel(pct: number | null): string {
  if (pct == null) return "";
  const warn = getWarnThreshold();
  const crit = Math.min(98, Math.max(warn + 10, 90));
  return pct >= crit ? "crit" : pct >= warn ? "warn" : "";
}

function groupNameOf(sv: StatusServer): string {
  return getNodeMeta(sv.id)?.group?.trim() || "";
}

export type ServerSortMode = "name" | "weight";
type LiveSortKey = "default" | "cpu" | "mem" | "net";

export interface ServerListOptions {
  groupInAll?: boolean;
  showPing?: boolean;
  sort?: ServerSortMode;
}

export interface ServersView {
  el: HTMLElement;
  dispose(): void;
  setDefaultView(mode: ViewMode): void;
  setListOptions(opts: ServerListOptions): void;
  update(p: StatusPayload, level: (sv: StatusServer) => string): void;
}

export function createServersView(
  onOpen: (id: number) => void,
  defaultView: ViewMode = "cards",
  initialOpts: ServerListOptions = {},
): ServersView {
  const pings = cardPings();
  let showPing = initialOpts.showPing !== false;
  let layout = "";
  let selectedGroup: string | null = null;
  let statusFilter: StatusFilter = "all";
  let query = "";
  let hasStoredView = readView() !== null;
  let viewMode: ViewMode = readView() ?? defaultView;
  let groupInAll = initialOpts.groupInAll === true;
  let sortMode: ServerSortMode = initialOpts.sort === "weight" ? "weight" : "name";
  let liveSort: LiveSortKey = "default";
  let lastPayload: StatusPayload | null = null;
  let lastLevel: (sv: StatusServer) => string = () => "good";

  const tabsWrap = h("div.sd-srv-tabs", { role: "tablist", "aria-label": t("Group") });
  const searchInput = h("input.sd-srv-input", {
    type: "search",
    placeholder: t("Filter servers…"),
    "aria-label": t("Filter servers…"),
    autocomplete: "off",
    spellcheck: "false",
  }) as HTMLInputElement;
  const statusWrap = h("div.sd-srv-status", { role: "group", "aria-label": t("Status") });
  const sortWrap = h("div.sd-srv-sort", { role: "group", "aria-label": t("Sort") });
  const viewWrap = h("div.sd-srv-mode", { role: "group", "aria-label": t("Layout") });
  const body = h("div.sd-srv-body");

  searchInput.addEventListener("input", () => {
    query = searchInput.value;
    renderList();
  });

  const toolbar = h(
    "div.sd-srv-bar",
    tabsWrap,
    h("div.sd-srv-ctl", h("label.sd-srv-search", searchInput), statusWrap, sortWrap, viewWrap),
  );
  const el = h("div.sd-servers", toolbar, body);

  const renderControls = () => {
    const servers = lastPayload?.servers ?? [];
    const onlineCount = servers.filter((s) => s.online).length;
    const offlineCount = servers.length - onlineCount;
    const warnCount = servers.filter((s) => s.online && lastLevel(s) === "warn").length;

    const groups = new Map<string, number>();
    let ungrouped = 0;
    for (const sv of servers) {
      const g = groupNameOf(sv);
      if (g) groups.set(g, (groups.get(g) ?? 0) + 1);
      else ungrouped++;
    }
    const groupList = [...groups.entries()];
    if (selectedGroup && selectedGroup !== "__ungrouped__" && !groups.has(selectedGroup)) {
      selectedGroup = null;
    }
    if (selectedGroup === "__ungrouped__" && !ungrouped) {
      selectedGroup = null;
    }

    // Group tabs (shown whenever groups exist)
    clear(tabsWrap);
    tabsWrap.hidden = groupList.length === 0;
    if (groupList.length > 0) {
      const addTab = (id: string | null, label: string, count: number) => {
        const b = h(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": String(selectedGroup === id),
            onclick: () => {
              selectedGroup = id;
              renderControls();
              renderList();
            },
          },
          label,
          h("span.sd-srv-cnt", String(count)),
        );
        tabsWrap.append(b);
      };
      addTab(null, t("All"), servers.length);
      for (const [name, count] of groupList) addTab(name, name, count);
      if (ungrouped > 0) addTab("__ungrouped__", t("Ungrouped"), ungrouped);
    }

    // Status filter buttons
    clear(statusWrap);
    const statuses: [StatusFilter, string, number | null][] = [
      ["all", t("All"), null],
      ["online", t("Online"), onlineCount],
      ["offline", t("Offline"), offlineCount || null],
      ["warn", t("High load"), warnCount || null],
    ];
    for (const [id, label, cnt] of statuses) {
      if ((id === "offline" || id === "warn") && !cnt && statusFilter !== id) continue;
      statusWrap.append(
        h(
          "button",
          {
            type: "button",
            "aria-pressed": String(statusFilter === id),
            "data-tone": id === "offline" ? "crit" : id === "warn" ? "warn" : "",
            onclick: () => {
              statusFilter = id;
              renderControls();
              renderList();
            },
          },
          label,
          cnt != null ? h("span.sd-srv-cnt", String(cnt)) : null,
        ),
      );
    }

    // Live sort selector
    clear(sortWrap);
    const defaultSortLabel = sortMode === "weight" ? t("Default") : "A–Z";
    for (const [id, label] of [
      ["default", defaultSortLabel],
      ["cpu", t("CPU")],
      ["mem", t("Memory")],
      ["net", t("Throughput")],
    ] as const) {
      sortWrap.append(
        h(
          "button",
          {
            type: "button",
            "aria-pressed": String(liveSort === id),
            onclick: () => {
              liveSort = id;
              renderControls();
              renderList();
            },
          },
          label,
        ),
      );
    }

    // Layout mode toggle
    clear(viewWrap);
    for (const [id, label] of [
      ["cards", t("Cards")],
      ["list", t("List")],
    ] as const) {
      viewWrap.append(
        h(
          "button",
          {
            type: "button",
            "aria-pressed": String(viewMode === id),
            onclick: () => {
              viewMode = id;
              hasStoredView = true;
              writeView(id);
              renderControls();
              renderList();
            },
          },
          label,
        ),
      );
    }
  };

  const makeMetric = (label: string, pct: number | null, valueText: string, sub: string) =>
    h(
      "div.sd-srv-m",
      h("div.sd-srv-mh", h("small", label), h("b", valueText)),
      h(
        "span.sd-dos-bar",
        h("i", {
          "data-level": barLevel(pct),
          style: { width: `${pct == null ? 0 : clamp(pct, 0, 100)}%` },
        }),
      ),
      h("span.sd-srv-ms", sub || "\u00a0"),
    );

  const makeCard = (sv: StatusServer) => {
    const lv = lastLevel(sv);
    const meta = getNodeMeta(sv.id);
    const cpuPct = sv.online && sv.sys ? sv.sys.cpu : null;
    const memPct = sv.online && sv.sys ? sv.sys.mem : null;
    const diskPct = sv.online && sv.sys ? sv.sys.disk : null;
    const bw = sv.bandwidth;
    const bwPct = bw && bw.limit > 0 ? clamp((bw.used / bw.limit) * 100, 0, 100) : null;

    const place = placeOf(sv.city, sv.cc);
    const specs = [
      sv.host?.cores ? `${sv.host.cores}C` : sv.sys?.cores ? `${sv.sys.cores}C` : "",
      sv.host?.mem ? bytes(sv.host.mem, 0) : "",
      virtName(sv.host?.virt),
    ]
      .filter(Boolean)
      .join(" · ");

    const expDays = sv.expires ? daysTo(sv.expires) : null;
    const expBadge =
      expDays != null && expDays <= 14
        ? h("span.sd-srv-exp", { "data-level": expDays <= 3 ? "crit" : "warn" }, inDays(expDays))
        : null;

    const trafficVal =
      bw && bw.limit > 0
        ? pctText(bwPct, 0)
        : sv.cycle
          ? bytes(sv.cycle.up + sv.cycle.down)
          : "—";
    const trafficSub =
      bw && bw.limit > 0
        ? `${bytes(bw.used)} / ${bytes(bw.limit)}`
        : sv.cycle
          ? `↑ ${bytes(sv.cycle.up)} · ↓ ${bytes(sv.cycle.down)}`
          : t("Not measured");

    const loadSub =
      sv.online && sv.sys?.load
        ? sv.sys.load.map((x) => x.toFixed(2)).join(" · ")
        : sv.sys?.cores
          ? tCount(sv.sys.cores, "{n} core", "{n} cores")
          : "";

    const card = h(
      "article.sd-srv-card",
      {
        "data-level": lv,
        role: "button",
        tabindex: "0",
        "aria-label": `${sv.name}: ${t("Open the full history of this server")}`,
        onclick: () => onOpen(sv.id),
        onkeydown: (e: KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen(sv.id);
          }
        },
      },
      h(
        "header.sd-srv-head",
        h(
          "div.sd-srv-id",
          h("i.sd-srv-dot", { "aria-hidden": "true" }),
          h("h3", sv.name),
        ),
        h(
          "div.sd-srv-badges",
          sv.host?.os ? osBadge(sv.host.os, "sm", true) : null,
          sv.cc ? h("span.sd-srv-cc", sv.cc) : null,
          h("span.sd-srv-up", sv.online && sv.sys?.uptime ? dur(sv.sys.uptime) : sv.online ? t("Online") : t("Offline")),
        ),
      ),
      h(
        "div.sd-srv-sub",
        h("span", [place, specs].filter(Boolean).join(" · ") || meta?.remark || "—"),
        expBadge,
      ),
      h(
        "div.sd-srv-metrics",
        makeMetric(t("CPU"), cpuPct, cpuPct == null ? "—" : pctText(cpuPct, 0), loadSub),
        makeMetric(t("Memory"), memPct, memPct == null ? "—" : pctText(memPct, 0), usedCompact(sv.sys?.mem_used, sv.sys?.mem_total)),
        makeMetric(t("Disk"), diskPct, diskPct == null ? "—" : pctText(diskPct, 0), usedCompact(sv.sys?.disk_used, sv.sys?.disk_total)),
        makeMetric(bw && bw.limit > 0 ? t("Monthly bandwidth") : t("Reported traffic"), bwPct, trafficVal, trafficSub),
      ),
      h(
        "footer.sd-srv-foot",
        h(
          "div.sd-srv-rates",
          h("span.up", sv.online ? `↑ ${rate(sv.speed?.up || 0)}` : "↑ —"),
          h("span.down", sv.online ? `↓ ${rate(sv.speed?.down || 0)}` : "↓ —"),
        ),
        h(
          "span.sd-srv-conn",
          sv.online && sv.sys?.tcp != null
            ? `TCP ${sv.sys.tcp} · UDP ${sv.sys.udp ?? 0}`
            : sv.online
              ? ""
              : t("Offline"),
        ),
      ),
    );
    card.dataset.id = String(sv.id);
    if (showPing && meta?.uuid) {
      card.append(h("div.sd-carriers", { hidden: true, "data-uuid": meta.uuid }));
    }
    return card;
  };

  const makeRow = (sv: StatusServer) => {
    const lv = lastLevel(sv);
    const cpuPct = sv.online && sv.sys ? sv.sys.cpu : null;
    const memPct = sv.online && sv.sys ? sv.sys.mem : null;
    const diskPct = sv.online && sv.sys ? sv.sys.disk : null;
    const bw = sv.bandwidth;
    const trafficText =
      bw && bw.limit > 0
        ? `${bytes(bw.used)} / ${bytes(bw.limit)}`
        : sv.cycle
          ? bytes(sv.cycle.up + sv.cycle.down)
          : "—";

    const miniMeter = (pct: number | null) =>
      h(
        "span.sd-srv-cell-m",
        h("b", pct == null ? "—" : pctText(pct, 0)),
        h("span.sd-dos-bar", h("i", { "data-level": barLevel(pct), style: { width: `${pct == null ? 0 : clamp(pct, 0, 100)}%` } })),
      );

    return h(
      "div.sd-srv-row",
      {
        "data-level": lv,
        role: "button",
        tabindex: "0",
        onclick: () => onOpen(sv.id),
        onkeydown: (e: KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen(sv.id);
          }
        },
      },
      h(
        "div.sd-srv-rname",
        h("i.sd-srv-dot", { "aria-hidden": "true" }),
        sv.host?.os ? osBadge(sv.host.os, "sm", true) : null,
        h("div", h("b", sv.name), h("small", placeOf(sv.city, sv.cc) || sv.cc || "—")),
      ),
      miniMeter(cpuPct),
      miniMeter(memPct),
      miniMeter(diskPct),
      h(
        "div.sd-srv-rrates",
        h("span.up", sv.online ? `↑ ${rate(sv.speed?.up || 0)}` : "—"),
        h("span.down", sv.online ? `↓ ${rate(sv.speed?.down || 0)}` : ""),
      ),
      h("span.sd-srv-rtraf", trafficText),
      h("span.sd-srv-rup", sv.online && sv.sys?.uptime ? dur(sv.sys.uptime) : sv.online ? t("Online") : t("Offline")),
    );
  };

  const renderList = () => {
    const servers = lastPayload?.servers ?? [];
    const q = query.trim().toLowerCase();

    const filtered = servers.filter((sv) => {
      const g = groupNameOf(sv);
      if (selectedGroup === "__ungrouped__" && g) return false;
      if (selectedGroup && selectedGroup !== "__ungrouped__" && g !== selectedGroup) return false;
      if (statusFilter === "online" && !sv.online) return false;
      if (statusFilter === "offline" && sv.online) return false;
      if (statusFilter === "warn" && !(sv.online && lastLevel(sv) === "warn")) return false;
      if (q) {
        const meta = getNodeMeta(sv.id);
        const hay = `${sv.name} ${sv.city} ${meta?.originalCity ?? ""} ${sv.cc} ${placeOf(sv.city, sv.cc)} ${meta?.group ?? ""} ${meta?.tags ?? ""} ${meta?.remark ?? ""} ${sv.host?.os ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      pings.reset();
      layout = "";
      clear(body);
      body.append(h("p.sd-srv-empty", t("Nothing matches the search")));
      return;
    }

    // Sort by active frontend selector (CPU / Memory / Throughput) or configured default (A-Z / weight).
    const byName = (a: StatusServer, b: StatusServer) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    const metricVal = (sv: StatusServer): number => {
      if (!sv.online) return -1;
      if (liveSort === "cpu") return sv.sys?.cpu ?? -1;
      if (liveSort === "mem") return sv.sys?.mem ?? -1;
      if (liveSort === "net") return (sv.speed?.up ?? 0) + (sv.speed?.down ?? 0);
      return 0;
    };
    const sorted = [...filtered].sort((a, b) => {
      if (liveSort !== "default") {
        const dm = metricVal(b) - metricVal(a);
        if (dm !== 0) return dm;
        return byName(a, b);
      }
      if (sortMode === "weight") {
        const dw = (getNodeMeta(a.id)?.weight ?? 0) - (getNodeMeta(b.id)?.weight ?? 0);
        return dw !== 0 ? dw : byName(a, b);
      }
      return byName(a, b);
    });

    const hasAnyGroups = servers.some((s) => groupNameOf(s) !== "");
    const buckets = new Map<string, StatusServer[]>();
    if (groupInAll && hasAnyGroups && !selectedGroup) {
      for (const sv of sorted) {
        const key = groupNameOf(sv) || "__ungrouped__";
        buckets.set(key, [...(buckets.get(key) ?? []), sv]);
      }
    } else {
      buckets.set("", sorted);
    }

    const signature = JSON.stringify([viewMode, showPing, [...buckets].map(([k, rows]) => [k, rows.map(s => s.id)])]);
    if (viewMode === "cards" && signature === layout) {
      // Keep focus, intersection observations and pending Ping samples across live ticks.
      const byId = new Map(filtered.map(s => [s.id, s]));
      for (const card of body.querySelectorAll<HTMLElement>(".sd-srv-card")) {
        const sv = byId.get(Number(card.dataset.id))!;
        const next = makeCard(sv);
        card.dataset.level = next.dataset.level;
        card.setAttribute("aria-label", next.getAttribute("aria-label")!);
        Array.from(next.children).forEach((child, i) => {
          if (child.classList.contains("sd-carriers")) return;
          const prev = card.children[i];
          if (!prev.isEqualNode(child)) prev.replaceWith(child);
        });
      }
      if (showPing) void pings.refresh();
      return;
    }
    layout = signature;
    pings.reset();
    clear(body);
    for (const [key, list] of buckets) {
      const section = h("section.sd-srv-grp");
      if (key) {
        section.append(
          h(
            "div.sd-srv-gh",
            h("span", key === "__ungrouped__" ? t("Ungrouped") : key),
            h("small", String(list.length)),
          ),
        );
      }
      if (viewMode === "list") {
        const table = h(
          "div.sd-srv-list",
          h(
            "div.sd-srv-lh",
            h("span", t("Server")),
            h("span", t("CPU")),
            h("span", t("Memory")),
            h("span", t("Disk")),
            h("span", t("Moving now")),
            h("span", t("Reported traffic")),
            h("span", t("Running for")),
          ),
          list.map(makeRow),
        );
        section.append(table);
      } else {
        section.append(h("div.sd-srv-grid", list.map(makeCard)));
      }
      body.append(section);
    }
    if (showPing && viewMode === "cards") pings.track(body);
  };

  return {
    el,
    dispose: pings.reset,
    setDefaultView(mode) {
      if (hasStoredView || viewMode === mode) return;
      viewMode = mode;
      if (lastPayload) {
        renderControls();
        renderList();
      }
    },
    setListOptions(opts) {
      const nextGroup = opts.groupInAll === true;
      const nextSort: ServerSortMode = opts.sort === "weight" ? "weight" : "name";
      const nextPing = opts.showPing !== false;
      if (nextGroup === groupInAll && nextSort === sortMode && nextPing === showPing) return;
      showPing = nextPing;
      groupInAll = nextGroup;
      sortMode = nextSort;
      if (lastPayload) renderList();
    },
    update(p, level) {
      lastPayload = p;
      lastLevel = level;
      renderControls();
      renderList();
    },
  };
}
