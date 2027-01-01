import { outlineVertexShader } from "@babylonjs/core/Shaders/outline.vertex";
import { ShaderStore } from "@babylonjs/core/Engines/shaderStore";

// The dark outline of the characters is their own mesh, swollen, drawn just before it. Swollen, it also comes forward:
// where a part barely lies under another (the cloud round Ambrose's head under his collar, the staff against the robe),
// its outline came out through what hides it, in black patches (2027-01-01). So it is set back from the camera, farther
// than it swells: its place on the screen does not change, only what it is hidden by.

// Meters.
const SET_BACK = 0.04;

const PLACED = "gl_Position=viewProjection*worldPos;";
// The depth a point would have a little farther on the same line of sight: for a perspective, z / w = far + near / w.
const SET_BACK_CODE = `${PLACED}
vec3 outlineAlong=vec3(viewProjection[0][3],viewProjection[1][3],viewProjection[2][3]);
if (dot(outlineAlong,outlineAlong)>0.0&&gl_Position.w>0.0) {
float outlineFar=dot(vec3(viewProjection[0][2],viewProjection[1][2],viewProjection[2][2]),outlineAlong)/dot(outlineAlong,outlineAlong);
gl_Position.z=outlineFar*gl_Position.w+(gl_Position.z-outlineFar*gl_Position.w)*gl_Position.w/(gl_Position.w+${SET_BACK.toFixed(3)});
}`;

export function setOutlinesBack(shader: string): string {
  return shader.includes("outlineAlong") ? shader : shader.replace(PLACED, SET_BACK_CODE);
}

ShaderStore.ShadersStore.outlineVertexShader = setOutlinesBack(outlineVertexShader.shader);
