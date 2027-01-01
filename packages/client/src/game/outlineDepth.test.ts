import assert from "node:assert/strict";
import { test } from "node:test";
import { Matrix, Vector3, Vector4 } from "@babylonjs/core/Maths/math.vector";
import { ShaderStore } from "@babylonjs/core/Engines/shaderStore";
import { setOutlinesBack } from "./outlineDepth";

test("the outline's shader of Babylon is still the one that is changed, once", () => {
  const shader = ShaderStore.ShadersStore.outlineVertexShader;
  assert.match(shader, /outlineAlong/);
  assert.equal(setOutlinesBack(shader), shader);
});

// The same sum as the shader's, with a real camera.
test("set back, a point has the depth of one a little farther on its line of sight", () => {
  const eye = new Vector3(3, 30, -22);
  const view = Matrix.LookAtLH(eye, new Vector3(0, 1, 2), Vector3.Up());
  const seen = view.multiply(Matrix.PerspectiveFovLH(0.5, 2, 1, 200));
  const m = seen.m;
  const at = (p: Vector3) => Vector4.TransformCoordinates(p, seen);
  const point = new Vector3(1, 1.5, 0);
  const { z, w } = at(point);
  const along = new Vector3(m[3], m[7], m[11]);
  const far = Vector3.Dot(new Vector3(m[2], m[6], m[10]), along) / along.lengthSquared();
  const moved = far + ((z / w - far) * w) / (w + 0.04);
  // Farther by 4 cm of depth, along the same line.
  const beyond = at(Vector3.Lerp(eye, point, (w + 0.04) / w));
  assert.ok(Math.abs(moved - beyond.z / beyond.w) < 1e-7);
  assert.ok(moved > z / w);
});
