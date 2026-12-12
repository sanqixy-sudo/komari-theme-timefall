// Run with Node 22.6+ and --experimental-strip-types.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.window = Object.assign(new EventTarget(), {
  setTimeout: (...args) => setTimeout(...args),
  clearTimeout: (timer) => clearTimeout(timer),
});
globalThis.document = new EventTarget();
const { bindChartPointer, clearChartPointer } = await import("../src/meridian/status/chartPointer.ts");

function chart(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(clearChartPointer);
  const target = new EventTarget();
  let visible = false;
  const reset = bindChartPointer(target, () => { visible = true; }, () => { visible = false; });
  function send(type, pointerType = "touch") {
    const event = Object.assign(new Event(type), { pointerType, pointerId: 1 });
    if (type !== "pointerleave") window.dispatchEvent(event);
    target.dispatchEvent(event);
  }
  function tap() {
    send("pointerdown");
    send("pointerup");
    send("lostpointercapture");
    send("pointerleave");
  }
  return { send, tap, reset, visible: () => visible };
}

test("touch release keeps the readout for one second after the most recent tap", (t) => {
  const c = chart(t);
  c.tap();
  t.mock.timers.tick(400);
  c.tap();
  t.mock.timers.tick(999);
  assert.equal(c.visible(), true);
  t.mock.timers.tick(1);
  assert.equal(c.visible(), false);
});

test("scroll, gesture cancellation and teardown dismiss without waiting", (t) => {
  const c = chart(t);
  c.tap();
  c.send("scroll");
  assert.equal(c.visible(), false);
  c.send("pointerdown");
  c.send("pointercancel");
  c.send("pointermove");
  assert.equal(c.visible(), false);
  c.tap();
  c.reset();
  assert.equal(c.visible(), false);
});

test("holding a finger or hovering a mouse has no expiry", (t) => {
  const c = chart(t);
  c.send("pointerdown");
  t.mock.timers.tick(2000);
  assert.equal(c.visible(), true);
  c.send("pointerup");
  c.send("pointermove", "mouse");
  c.send("pointerup", "mouse");
  t.mock.timers.tick(2000);
  assert.equal(c.visible(), true);
  c.send("pointerleave", "mouse");
  assert.equal(c.visible(), false);
});
