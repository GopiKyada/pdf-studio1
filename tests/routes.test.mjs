import assert from "node:assert/strict";
import { toolPages, readRoute, pathFor, openLink } from "../src/lib/routes.mjs";
assert.equal(toolPages.length, 12);
assert.equal(new Set(toolPages.map(t => t.path)).size, 12);
for (const tool of toolPages) {
  const path = pathFor(tool.mode);
  assert.equal(readRoute({ pathname: path, hash: "" }), tool.mode);
  assert.equal(readRoute({ pathname: path + "/", hash: "" }), tool.mode);
  assert.equal(readRoute({ pathname: "/", hash: "#" + path }), tool.mode);
}
assert.equal(readRoute({ pathname: "/", hash: "" }), "home");
assert.equal(pathFor("home"), "/");
assert.equal(readRoute({ pathname: "/unknown", hash: "" }), "home");
let selected = null;
let prevented = false;
openLink({ button: 0, preventDefault() { prevented = true; } }, "merge", mode => selected = mode);
assert.equal(selected, "merge");
assert.equal(prevented, true);
openLink({ button: 0, ctrlKey: true, preventDefault() { throw new Error("Modifier click should not be intercepted"); } }, "scan", () => { throw new Error("Modifier click should be native"); });
console.log("PASS: twelve clean tool routes, legacy links, dashboard fallback, normal browser link behavior.");
