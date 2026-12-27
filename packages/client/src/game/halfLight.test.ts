import assert from "node:assert/strict";
import { test } from "node:test";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Scene } from "@babylonjs/core/scene";
import { enableHalfLight, type HalfGrade } from "./halfLight";

const POINT = "#define CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR";
const DECLARATIONS = "#define ADDITIONAL_FRAGMENT_DECLARATION\n#define ADDITIONAL_UBO_DECLARATION\n";

test("a shader still being prepared when the grade comes does not use what it does not declare", () => {
  const scene = new Scene(new NullEngine());
  const material = new PBRMaterial("stone", scene);
  // As Babylon does for each shader: the code is only completed later, once its files are there.
  const prepare = () => {
    const info = { defines: {}, fallbacks: null, fallbackRank: 0, attributes: [], uniforms: [], samplers: [], uniformBuffersNames: [], customCode: undefined as ((type: string, code: string) => string) | undefined, indexParameters: {}, mesh: undefined };
    material._callbackPluginEventGeneric(128, info as never);
    return info.customCode!;
  };
  material.buildUniformLayout();
  const early = prepare();
  enableHalfLight(scene, { axis: { x: 0, z: 1 }, blend: 1, dawn: [1, 1, 1], dusk: [1, 1, 1] } as HalfGrade);
  const code = early("fragment", DECLARATIONS + POINT);
  // The fault itself: the code is there, its uniforms are not.
  const used = code.indexOf("halfAxis");
  assert.ok(used > 0);
  assert.ok(!/(uniform )?vec3 halfAxis;/.test(code));
  // So it only counts in the shaders made since, which have the define.
  const before = code.slice(0, used);
  assert.ok(before.lastIndexOf("#ifdef HALF_LIGHT") > before.lastIndexOf(POINT));
  assert.equal((code.match(/#if/g) ?? []).length, (code.match(/#endif/g) ?? []).length);
  material.buildUniformLayout();
  assert.match(prepare()("fragment", DECLARATIONS + POINT), /vec3 halfAxis;/);
});
