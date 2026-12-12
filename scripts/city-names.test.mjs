// Run with Node 22.6+ and --experimental-strip-types.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { cityKey, cityRegion } from "../src/komari/cityKey.ts";
import { loadCityNames, regionalCityName } from "../src/komari/cityNames.ts";
import { applyIpCityLocations, resolveNodesGeo } from "../src/komari/cityResolver.ts";

const cn = "zh-Hans";
const tw = "zh-Hant";
function locate(cc, city, lang = cn, fields = {}, custom) {
  const node = { uuid: "vps", name: "Edge", region: cc, ipv4: "8.8.8.8", ...fields };
  const local = resolveNodesGeo([node], custom, lang);
  const cached = new Map([[node.ipv4, { city, countryCode: cc, lat: 37.45, lng: -122.15 }]]);
  return applyIpCityLocations([node], local, cached, lang).get(node.uuid);
}

test("core places, unmodified coordinates and country-only results work without loading regions", () => {
  assert.equal(locate("DE", "Nuremberg", tw).cityLabel, "紐倫堡");
  assert.equal(locate("US", "Austin").cityLabel, "奥斯汀");
  assert.equal(locate("US", "Los Angeles (Central-Alameda)").cityLabel, "洛杉矶");
  assert.equal(locate("HK", "HK").cityLabel, "");
  assert.equal(locate("AQ", "Antarctica").cityLabel, "");
  assert.equal(locate("US", "Palo Alto", cn, { tags: "loc:1,2" }).source, "explicit");
  const custom = locate("US", "Palo Alto", cn, { tags: "loc:3,4" }, '{"vps":[0,0]}');
  assert.deepEqual([custom.lat, custom.lng, custom.source], [0, 0, "explicit"]);
  assert.equal(locate("US", "Palo Alto", cn, {}, '{"vps":"Frankfurt"}').cityLabel, "法兰克福");
  assert.equal(cityKey("DE", "Nürnberg"), cityKey("DE", "NURNBERG"));
  assert.notEqual(cityKey("US", "Orange"), cityKey("AU", "Orange"));
});

test("load each required region once, retain raw IP names for English and avoid fuzzy matches", { timeout: 5000 }, async () => {
  const rows = [
    ["US", "Palo Alto", "帕洛阿尔托"], ["US", "Manassas", "马纳萨斯"], ["US", "Orange", "奥兰治"],
    ["CA", "Beauharnois", "博阿努瓦"], ["DE", "Nürnberg", "纽伦堡"], ["DE", "Nuernberg", "纽伦堡"],
    ["HK", "Kwai Chung", "葵涌"], ["HK", "SHEK-KIP MEI", "石硖尾"], ["AQ", "McMurdo Station", "麦克默多站"],
    ["BR", "São Paulo", "圣保罗"], ["NL", "Dronten", "德龙滕"], ["JP", "Inzai", "印西"],
    ["IN", "Bengaluru", "班加罗尔"], ["ZA", "Cape Town", "开普敦"], ["NZ", "Auckland", "奥克兰"],
    ["CN", "Langfang", "廊坊"], ["RU", "Владивосток", "海参崴"],
  ];
  const servers = rows.map(([cc, city]) => ({ cc, city }));
  const parts = new Set(servers.map(s => cityRegion(s.cc)));
  let count = 0;
  loadCityNames(servers, "en", () => count++);
  loadCityNames([{ cc: "US", city: "1.23, -2.34" }, { cc: "DE", city: "纽伦堡" }], cn, () => count++);
  assert.equal(locate("US", "Palo Alto").cityLabel, "Palo Alto");
  await new Promise(resolve => {
    const redraw = () => { if (++count === parts.size) resolve(); };
    loadCityNames(servers, cn, redraw);
    loadCityNames(servers, tw, redraw);
  });
  loadCityNames(servers, cn, () => count++);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(count, parts.size);
  for (const [cc, city, expected] of rows) {
    const geo = locate(cc, city);
    assert.equal(geo.cityLabel, expected, city);
    assert.deepEqual([geo.originalCity, geo.lat, geo.lng], [city, 37.45, -122.15]);
    assert.equal(locate(cc, city, "en").cityLabel, city);
  }
  assert.equal(locate("HK", "Shek Kip Mei", tw).cityLabel, "石硤尾");
  assert.equal(locate("US", "Kwai Chung").cityLabel, "Kwai Chung");
  assert.equal(locate("US", "Orange Heights").cityLabel, "Orange Heights");
  assert.equal(regionalCityName("ZZ", "Nürnberg", cn), "Nürnberg");
});

test("all offline keys belong to the correct shard and have Chinese labels", async () => {
  const dir = new URL("../src/komari/places/", import.meta.url);
  const countries = new Set();
  const unique = new Set();
  for (const file of await readdir(dir)) {
    if (!file.endsWith(".js")) continue;
    const { default: names } = await import(new URL(file, dir));
    for (const [key, labels] of Object.entries(names)) {
      const cc = key.slice(0, 2);
      assert.equal(file, "cities-" + cityRegion(cc) + ".js");
      assert.ok(!unique.has(key));
      countries.add(cc);
      unique.add(key);
      assert.ok(labels.length >= 1 && labels.length <= 2);
      for (const name of labels) assert.match(name, /\p{Script=Han}/u);
    }
  }
  assert.ok(countries.size >= 220 && unique.size >= 9000);
});
