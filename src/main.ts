import "./meridian/status/drawer.css";
import "./meridian/status/stranding.css";
import "./meridian/cjk.css";
import "./styles.css";
import "./hud.css";
import { currentLang, detectBrowserLang, langs, normalizeLang, setLang, t, type Lang } from "./meridian/i18n";
import { readColors } from "./meridian/status/chart";
import type { SeriesPayload } from "./meridian/status/details";
import { h, icon } from "./meridian/status/dom";
import {
  loadHistory,
  refreshStrandingLang,
  setDefaultServerView,
  setFooterExtra,
  setScenery,
  setIntro,
  setServerListOptions,
  setVisibleChapters,
  setWeather,
  startStranding,
  strandingUpdate,
  type Weather,
} from "./meridian/status/stranding";
import { komariApi, type HistoryRecord } from "./komari/api";
import { fetchFleetAvailability } from "./komari/availability";
import { resolveNodesGeo } from "./komari/cityResolver";
import { loadCityNames } from "./komari/cityNames";
import { getNodePublicIps, readCachedIpLocations, resolveNodeIpCities, type IpCityLocation } from "./komari/ipGeo";
import { buildKomariSeries, rangeToHours } from "./komari/series";
import { displaySiteName, last30Days, makePayload, nodeId, nodeLevel, setWarnThreshold } from "./komari/status";
import type { LiveDataSnapshot, NodeBasicInfo, PublicInfo } from "./komari/types";
import type { Availability } from "./meridian/status/types";
import { showLogin } from "./dialogs";
import { bgm } from "./audio";
import { initDrawer, openDrawer, refreshDrawerLang, syncDrawerPayload } from "./drawer";

const demoMode = import.meta.env.DEV && (!import.meta.env.VITE_API_TARGET || new URLSearchParams(location.search).has("demo"));
const demo = demoMode ? import("./komari/demo") : undefined;
const tools = h("div.tools");
const host = h("div.top", { hidden: true }, tools);
const footer = h(
  "footer.foot",
  { hidden: true },
  h("a", { href: "https://github.com/komari-monitor/komari", target: "_blank", rel: "noopener noreferrer" }, "Powered by Komari Monitor."),
  " · ",
  h(
    "a",
    {
      href: import.meta.env.DEV ? "https://github.com/Dokoyamo-Lisa/Meridian" : import.meta.env.BASE_URL + "source.zip",
      ...(import.meta.env.DEV ? { target: "_blank", rel: "noopener noreferrer" } : {}),
    },
    "Source (AGPL-3.0)",
  ),
  " · ",
  h("a", { href: "https://www.naturalearthdata.com/", target: "_blank", rel: "noopener noreferrer" }, "Natural Earth"),
);
document.body.append(host, footer);

let publicInfo: PublicInfo | undefined;
let nodes: NodeBasicInfo[] = [];
let snapshot: LiveDataSnapshot | undefined;
let demoEventsCache: import("./meridian/status/types").StatusEvent[] | undefined;
let weatherChoice: Weather | undefined;
let state = "Connecting…";
let loggedIn = false;
let privateSite = false;
const ipLocations = new Map<string, IpCityLocation>();
let ipLookupController: AbortController | null = null;
let ipLookupSig = "";
const availabilityMap = new Map<string, Availability>();
let nextAvailabilityAt = 0;
let availabilityLoading = false;

function readPreference(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writePreference(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Retain the in-page choice. */ }
}

function asWeather(value: unknown): Weather | undefined {
  return value === "clear" || value === "rain" || value === "auto" ? value : undefined;
}

const compactHud = window.matchMedia("(max-width: 959px)");
const statusLine = h(
  "div.sd-status",
  h("span.live", { role: "status" }, h("i", { "aria-hidden": "true" }), h("span")),
  h("span.sd-clock#sdClock"),
);

function updateLinkState(value: string) {
  state = value;
  statusLine.querySelector(".live")!.classList.toggle("stale", value === "Disconnected");
  const label = statusLine.querySelector(".live span")!;
  if (label.textContent !== t(value)) label.textContent = t(value);
  tools.classList.toggle("stale", value === "Disconnected");
}

function closeAllMenus(except?: Element | null) {
  tools.querySelectorAll<HTMLDetailsElement>("details[open]").forEach((el) => {
    if (el !== except) el.open = false;
  });
}

function menu(key: string, label: string, glyph: Node, content: HTMLElement) {
  const panel = h(
    "details.sd-" + key,
    { name: "timefall-tools" },
    h("summary.sd-tab", glyph, h("span", t(label))),
    content,
  ) as HTMLDetailsElement;
  panel.addEventListener("toggle", () => {
    if (panel.open) closeAllMenus(panel);
  });
  return panel;
}

function focusMenu(key: string) {
  tools.querySelector<HTMLElement>(`.sd-${key} > summary`)?.focus({ preventScroll: true });
}

for (const type of ["pointerdown", "focusin"]) {
  document.addEventListener(type, (e) => {
    closeAllMenus((e.target as Element | null)?.closest(".sd-tools details"));
  });
}
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const open = tools.querySelector<HTMLDetailsElement>("details[open]");
  if (!open) return;
  open.open = false;
  open.querySelector("summary")?.focus({ preventScroll: true });
});

function buildMusicMenu() {
  const eq = h("span.sd-eq", { "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"), h("i"));
  const trackName = h("span.sd-bgm-tname");
  const trackNumber = h("span.sd-bgm-index");
  const control = (label: string, glyph: string, onclick: () => void) =>
    h("button", { type: "button", "aria-label": t(label), title: t(label), onclick }, icon(glyph));
  const shuffle = control("Shuffle", "shuffle", () => bgm.toggleShuffle());
  const prev = control("Previous", "prev", () => bgm.prev());
  const next = control("Next", "next", () => bgm.next());
  const toggle = control("Play music", "play", () => bgm.toggle());
  toggle.className = "sd-bgm-toggle";
  toggle.append(icon("pause"));
  const volLabel = h("span.sd-bgm-pct");
  const volInput = h("input", {
    type: "range",
    min: "0",
    max: "100",
    step: "1",
    "aria-label": t("Volume"),
  }) as HTMLInputElement;
  volInput.addEventListener("input", () => bgm.setVolume(Number(volInput.value) / 100));
  const hint = h("span.sd-bgm-hint");
  const panel = menu("bgm", "Music", eq,
    h("div.tool-menu.sd-bgm-menu",
      h("div.sd-bgm-head", hint, trackNumber),
      trackName,
      h("div.sd-bgm-nav", prev, toggle, next, shuffle),
      h("label.sd-bgm-vol", h("span", t("Volume")), volInput, volLabel),
    ),
  );

  const sync = () => {
    const st = bgm.currentState;
    panel.dataset.state = st;
    const playing = st === "playing";
    toggle.title = t(playing ? "Pause music" : "Play music");
    toggle.setAttribute("aria-label", toggle.title);
    const multiple = bgm.trackCount > 1;
    prev.hidden = next.hidden = shuffle.hidden = trackNumber.hidden = !multiple;
    shuffle.setAttribute("aria-pressed", String(bgm.isShuffle));
    trackNumber.textContent = `${bgm.currentTrackIndex + 1} / ${bgm.trackCount}`;
    trackName.textContent = trackName.title = bgm.currentTrackTitle;
    const pct = Math.round(bgm.currentVolume * 100);
    volInput.value = String(pct);
    volInput.style.setProperty("--volume", `${pct}%`);
    volLabel.textContent = `${pct}%`;
    hint.textContent = t(st === "waiting" ? "Click anywhere to start" : playing ? "Playing" : "Muted");
  };
  sync();
  return { panel, sync };
}

let syncMusicUi: (() => void) | null = null;
bgm.onChange(() => syncMusicUi?.());
compactHud.addEventListener("change", renderTools);

function renderTools() {
  const compact = compactHud.matches;
  const weather = weatherChoice ?? asWeather(publicInfo?.theme_settings?.weather) ?? "auto";
  const music = buildMusicMenu();
  syncMusicUi = music.sync;

  // Both layouts share the same choices and handlers. Compact screens show the choices inline.
  function choices(key: string, label: string, glyph: string, options: [string, boolean, () => void][]) {
    const list = h("div.sd-options", { role: "group", "aria-label": t(label) },
      options.map(([name, active, action]) => h("button", {
        type: "button",
        "aria-pressed": String(active),
        onclick: () => {
          closeAllMenus();
          action();
          focusMenu(compact ? "more" : key);
        },
      }, name)),
    );
    return compact
      ? h("div.sd-option-group", h("div.sd-option-label", icon(glyph), t(label)), list)
      : menu(key, label, icon(glyph), h("div.tool-menu", list));
  }

  const languageMenu = choices("lang", "Language", "lang",
    langs.map(({ id, name }) => [name, currentLang() === id, () => void changeLanguage(id)]),
  );
  const weatherMenu = choices("weather", "Weather", "sky",
    ([["auto", "Automatic"], ["clear", "Clear skies"], ["rain", "Rain"]] as const).map(([id, name]) => [
      t(name), weather === id, () => {
        weatherChoice = id;
        writePreference("timefall.weather", id);
        setWeather(id);
        renderTools();
      },
    ]),
  );
  const account = demoMode
    ? null
    : loggedIn
      ? h("a.sd-tab.pill-btn", { href: "/admin" }, icon("account"), h("span", t("Administration")))
      : h("button.sd-tab.pill-btn", { type: "button", onclick: () => {
          closeAllMenus();
          if (publicInfo) showLogin(publicInfo);
        } }, icon("account"), h("span", t("Sign in")));

  const actions = h("div.sd-actions", music.panel);
  tools.replaceChildren();
  if (compact) {
    const more = h("div.tool-menu.sd-more-menu", statusLine, languageMenu, weatherMenu);
    actions.append(menu("more", "More", icon("sliders"), more));
    if (account) (privateSite ? actions : more).append(account);
  } else {
    tools.append(statusLine);
    actions.append(languageMenu, weatherMenu);
    if (account) actions.append(account);
  }
  tools.append(actions);
  updateLinkState(state);
}

function draw() {
  if (!publicInfo || !snapshot) {
    const emptyMessage = privateSite
      ? "Sign in to view the nodes."
      : state === "Disconnected"
        ? "Could not connect to Komari."
        : "Reading the network…";
    strandingUpdate(null, nodeLevel, { events: true, emptyMessage });
    syncDrawerPayload(null);
    return;
  }
  const useIpGeo = !demoMode && publicInfo.theme_settings?.ip_geolocation !== false;
  const payload = makePayload(
    publicInfo,
    nodes,
    snapshot,
    demoMode,
    demoEventsCache,
    useIpGeo ? ipLocations : undefined,
    availabilityMap.size > 0 ? availabilityMap : undefined,
  );
  strandingUpdate(payload, nodeLevel, { events: true });
  syncDrawerPayload(payload);
  loadCityNames(payload.servers, currentLang(), draw);
}

async function refreshAvailability() {
  if (demoMode || availabilityLoading || !publicInfo || !nodes.length) return;
  if (Date.now() < nextAvailabilityAt) return;
  availabilityLoading = true;
  try {
    const fresh = await fetchFleetAvailability(nodes, last30Days(), publicInfo.metric_retention_days);
    if (fresh.size > 0) {
      availabilityMap.clear();
      for (const [uuid, av] of fresh) availabilityMap.set(uuid, av);
      nextAvailabilityAt = Date.now() + 5 * 60_000;
      draw();
    } else {
      nextAvailabilityAt = Date.now() + 60_000;
    }
  } finally {
    availabilityLoading = false;
  }
}

function syncIpGeolocation() {
  if (demoMode || !publicInfo || publicInfo.theme_settings?.ip_geolocation === false) {
    ipLookupController?.abort();
    ipLookupController = null;
    ipLookupSig = "";
    return;
  }
  const coordinates = publicInfo.theme_settings?.custom_coordinates;
  const localGeo = resolveNodesGeo(nodes, typeof coordinates === "string" ? coordinates : undefined, currentLang());
  const lookupNodes = nodes.filter((node) => localGeo.get(node.uuid)?.source !== "explicit");
  const sig = lookupNodes.map((n) => `${n.uuid}:${getNodePublicIps(n).join(",")}`).join("|");
  if (sig === ipLookupSig) return;
  ipLookupSig = sig;

  const cached = readCachedIpLocations(lookupNodes);
  let hydrated = false;
  for (const [ip, loc] of cached) {
    if (!ipLocations.has(ip)) {
      ipLocations.set(ip, loc);
      hydrated = true;
    }
  }
  if (hydrated) draw();

  ipLookupController?.abort();
  const controller = new AbortController();
  ipLookupController = controller;
  void resolveNodeIpCities(lookupNodes, controller.signal, (ip, loc) => {
    ipLocations.set(ip, loc);
    if (!controller.signal.aborted) draw();
  });
}

async function changeLanguage(lang: Lang) {
  await setLang(lang);
  writePreference("language", lang === "zh-Hans" ? "zh-CN" : lang === "zh-Hant" ? "zh-TW" : "en");
  renderTools();
  draw();
  refreshStrandingLang();
  refreshDrawerLang();
  focusMenu(compactHud.matches ? "more" : "lang");
}

async function readHistory(uuid: string, hours: number, kind = "all"): Promise<HistoryRecord[]> {
  return demo ? (await demo).demoHistory(uuid, hours) : komariApi.getHistory(uuid, hours, kind);
}

async function loadNodeSeries(sid: number, range: string): Promise<SeriesPayload | null> {
  const node = nodes.find((candidate) => nodeId(candidate.uuid) === sid);
  if (!node) return null;
  if (demo) {
    return (await demo).demoSeries(node.uuid, range);
  }
  const hours = rangeToHours(range);
  const [records, pingRes, publicTasks] = await Promise.all([
    komariApi.getHistory(node.uuid, hours, "all"),
    komariApi.getPingRecords(node.uuid, hours),
    komariApi.getPublicPingTasks(),
  ]);
  return buildKomariSeries(node, range, records, pingRes, publicTasks);
}

async function seedNetworkHistory() {
  const queue = [...nodes];
  const data: Record<number, [number, number, number][]> = {};
  const cutoff = Date.now() / 1000 - 1800;
  const run = async () => {
    for (let node = queue.shift(); node; node = queue.shift()) {
      try {
        const rows = await readHistory(node.uuid, 1, "network");
        data[nodeId(node.uuid)] = rows
          .flatMap((row): [number, number, number][] => {
            const time = Date.parse(row.time) / 1000;
            const up = row.net_out ?? row.network?.up;
            const down = row.net_in ?? row.network?.down;
            return time >= cutoff && (up != null || down != null) ? [[time, up ?? 0, down ?? 0]] : [];
          })
          .sort((a, b) => a[0] - b[0]);
      } catch {
        // Live samples still populate this node's graph if the history endpoint is unavailable.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(queue.length, 5) }, run));
  loadHistory(data);
}

let running = false;
let pollTimer: number | undefined;
let nextInventory = 0;
let seededHistory = false;

function applyThemeSettings(info: PublicInfo) {
  const s = info.theme_settings ?? {};
  const scenery = {
    preset: (s.wallpaper_preset === "scenic" ? "scenic" : "meridian") as "meridian" | "scenic",
    clearUrl: typeof s.wallpaper_clear_url === "string" ? s.wallpaper_clear_url : "",
    rainUrl: typeof s.wallpaper_rain_url === "string" ? s.wallpaper_rain_url : "",
    source: (s.wallpaper_source === "local" ? "local" : "cdn") as "local" | "cdn",
    localFallback: s.wallpaper_local_fallback !== false,
    timeoutSec: Math.min(15, Math.max(2, Number(s.wallpaper_fallback_timeout) || 4)),
    rainEffect: s.rain_effect !== false,
    ambientFx: s.ambient_fx !== false,
  };
  const intro = s.intro_animation !== "off" && s.intro_animation !== false;
  setIntro(intro);
  if (!demoMode) writePreference("timefall.intro", intro ? "links" : "off");
  setWeather(weatherChoice ?? asWeather(s.weather) ?? "auto", !snapshot);
  setScenery(scenery);
  if (!demoMode) {
    try {
      const ct = typeof s.custom_title === "string" ? s.custom_title.trim() : "";
      if (ct) localStorage.setItem("timefall.customTitle", ct);
      else localStorage.removeItem("timefall.customTitle");
    } catch { /* ignore */ }
  }
  setDefaultServerView(s.default_server_view === "list" ? "list" : "cards");
  setServerListOptions({
    groupInAll: s.server_all_grouping === true,
    showPing: !demoMode && s.show_card_ping !== false && s.show_servers_chapter !== false,
    sort: s.server_sort === "weight" ? "weight" : "name",
  });
  setVisibleChapters({
    map: s.show_map_chapter !== false,
    weather: s.show_weather_chapter !== false,
    servers: s.show_servers_chapter !== false,
  });
  setWarnThreshold(s.warn_threshold);
  setFooterExtra(typeof s.footer_text === "string" ? s.footer_text : "");
  const rawVol = typeof s.bgm_volume === "number" ? s.bgm_volume : typeof s.bgm_volume === "string" && s.bgm_volume.trim() ? Number(s.bgm_volume) : NaN;
  const rawStart = typeof s.bgm_custom_start === "number" ? s.bgm_custom_start : typeof s.bgm_custom_start === "string" && s.bgm_custom_start.trim() ? Number(s.bgm_custom_start) : NaN;
  const rawTimeout = typeof s.bgm_fallback_timeout === "number" ? s.bgm_fallback_timeout : typeof s.bgm_fallback_timeout === "string" && s.bgm_fallback_timeout.trim() ? Number(s.bgm_fallback_timeout) : NaN;
  bgm.configure({
    enabled: s.bgm_enabled !== false,
    source: s.bgm_source === "local" ? "local" : "cdn",
    localFallback: s.bgm_local_fallback !== false,
    fallbackTimeoutSec: Number.isFinite(rawTimeout) ? rawTimeout : 6,
    shuffle: s.bgm_shuffle === true,
    url: typeof s.bgm_url === "string" ? s.bgm_url : "",
    defaultVolume: Number.isFinite(rawVol) ? rawVol / 100 : undefined,
    startTime: Number.isFinite(rawStart) && rawStart >= 0 ? rawStart : 0,
  });
  requestAnimationFrame(() => bgm.start());
}

let inventoryEpoch = 0;
function fetchInventory() {
  const epoch = ++inventoryEpoch;
  const account = komariApi.getMe().catch(() => ({ logged_in: false }));
  void account.then(({ logged_in }) => {
    if (epoch !== inventoryEpoch || loggedIn === logged_in) return;
    loggedIn = logged_in;
    renderTools();
  });
  const info = komariApi.getPublicInfo();
  const fleet = Promise.all([komariApi.getNodes(), komariApi.getNodesLatestStatus()])
    .then(([nodes, live]) => ({ nodes, live }), () => null);
  return { info, account, fleet };
}

async function poll() {
  if (running || document.hidden) return;
  running = true;
  try {
    if (demo) {
      const fixture = await demo;
      const first = !publicInfo;
      publicInfo = fixture.demoInfo;
      nodes = fixture.demoNodes;
      snapshot = fixture.demoSnapshot();
      if (first) {
        demoEventsCache = fixture.demoEvents();
        applyThemeSettings(publicInfo);
        setWeather(weatherChoice ?? asWeather(publicInfo.theme_settings?.weather) ?? "auto", true);
        renderTools();
      }
    } else if (!publicInfo || Date.now() >= nextInventory) {
      const first = !publicInfo;
      const { info: infoRequest, account, fleet } = fetchInventory();
      const info = await infoRequest;
      const weatherChanged = publicInfo?.theme_settings?.weather !== info.theme_settings?.weather;
      publicInfo = info;
      const pageTitle = displaySiteName(info);
      if (pageTitle) document.title = pageTitle;
      const wasPrivate = privateSite;
      if (info.private_site) {
        privateSite = !(await account).logged_in;
        if (privateSite) {
          nodes = [];
          snapshot = undefined;
          ipLookupController?.abort();
          availabilityMap.clear();
        }
      } else {
        privateSite = false;
      }
      applyThemeSettings(info);
      if (first || weatherChanged || wasPrivate !== privateSite) renderTools();
      if (first) draw();
      if (!privateSite) {
        const fresh = await fleet;
        if (!fresh) throw new Error("Inventory unavailable");
        nodes = fresh.nodes;
        snapshot = fresh.live;
        syncIpGeolocation();
        void refreshAvailability();
      }
      nextInventory = Date.now() + 60_000;
    } else if (!privateSite) {
      snapshot = await komariApi.getNodesLatestStatus();
    }
    updateLinkState(demoMode ? "Demo" : privateSite ? "Private" : "Live");
    if (!seededHistory && snapshot && nodes.length && publicInfo?.theme_settings?.show_weather_chapter !== false) {
      seededHistory = true;
      const chapter = document.querySelector("#sdWeatherCh");
      if (chapter) {
        const near = new IntersectionObserver(entries => {
          if (!entries.some(e => e.isIntersecting)) return;
          near.disconnect();
          void seedNetworkHistory();
        }, { rootMargin: "480px" });
        near.observe(chapter);
      }
    }
  } catch {
    updateLinkState("Disconnected");
  } finally {
    running = false;
    draw();
    if (!document.hidden) pollTimer = window.setTimeout(() => void poll(), 5000);
  }
}

async function start() {
  const stored = readPreference("language");
  await setLang(normalizeLang(stored) ?? (stored === "zh-CN" ? "zh-Hans" : stored === "zh-TW" ? "zh-Hant" : detectBrowserLang()));
  readColors();
  weatherChoice = asWeather(readPreference("timefall.weather"));
  setWeather(weatherChoice ?? "auto", true);
  renderTools();
  setIntro(readPreference("timefall.intro") === "links");
  initDrawer(loadNodeSeries);
  startStranding((id) => openDrawer(id));
  draw();
  if (!demo) komariApi.rpc.connect();
  document.addEventListener("visibilitychange", () => {
    window.clearTimeout(pollTimer);
    if (!document.hidden) void poll();
  });
  void poll();
}

void start();
