import { test } from "node:test";
import assert from "node:assert/strict";
import { WORLD, fitView, projector, worldView } from "../src/meridian/status/mapView.ts";
import { resolveNodesGeo } from "../src/komari/cityResolver.ts";
import { continent } from "../src/komari/regions.ts";

test("Antarctic country, coordinates and mobile filter agree", () => {
  const nodes = [
    { uuid: "a", name: "Edge", region: "🇦🇶" },
    { uuid: "b", name: "Edge", region: "AQ", tags: "loc:-77.85,166.67" },
    { uuid: "c", name: "Pole", tags: "loc:-90,0" },
  ];
  const points = resolveNodesGeo(nodes, undefined, "zh-Hans");
  assert.equal(points.get("a").source, "country");
  assert.equal(points.get("c").lat, -90);
  for (const node of nodes) assert.equal(continent.get(points.get(node.uuid).countryCode), "Antarctica");
});

test("world view preserves the original framing without polar nodes", () => {
  assert.deepEqual(worldView([]), WORLD);
  assert.deepEqual(worldView([[-34, 151], [22, 114]]), WORLD);
  assert.equal(projector({ ...WORLD, globe: 1 }, 390, 288).row(260), null);
});

test("world and zoomed views include both the South Pole and coastal stations", () => {
  for (const [width, height, globe] of [[1440, 552, 0], [390, 288, 1]]) {
    for (const pts of [[[-90, 0]], [[-77.85, 166.67]], [[-90, 0], [-77.85, 166.67], [-62, -59]]]) {
      for (const view of [{ ...worldView(pts), globe }, fitView(pts, 42, width / height), fitView(pts, 14, width / height)]) {
        const { point, row } = projector(view, width, height);
        for (const [lat, lon] of pts) {
          const { x, y } = point(lat, lon);
          assert.ok(x > 0 && x < width && y > 0 && y < height);
          assert.ok(Math.abs(row(y).lat - lat) < 1e-6);
        }
      }
    }
  }
});
