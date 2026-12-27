import assert from "node:assert/strict";
import { test } from "node:test";
import { hasContent } from "./materialTable";

test("a table of zeros, whatever its alpha, is an empty one", () => {
  assert.equal(hasContent(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1])), false);
  assert.equal(hasContent(new Float32Array([0, 0, 0, 1, 0.5, 0.2, 0, 1])), true);
  assert.equal(hasContent([]), false);
});
