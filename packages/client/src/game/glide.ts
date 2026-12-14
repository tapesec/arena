import { TICK_RATE } from "@arena/shared";

// Time given to reach a position received from the server (s): two server steps. One step would be enough when the
// updates arrive like clockwork, but the character would stop dead each time one comes late; with two, an update can
// be a whole step late before that happens.
export const GLIDE_TIME = 2 / TICK_RATE;

// Display of a character moved by the server, which only says where it is 20 times a second: each position received is
// reached at constant speed over GLIDE_TIME, from wherever the character is shown. While it runs, a new position
// arrives before the previous one is reached, and the character keeps the speed it has on the server, in even steps.
// (Catching up a fraction of the gap each image, as done before, made every character advance in a three image cycle:
// a long step when the position arrives, then shorter and shorter ones.)
export class ServerGlide {
  private toX = NaN;
  private toZ = NaN;
  private left = 0;

  // The character was placed by something else (prediction, respawn): the next position starts a new move.
  reset() {
    this.toX = NaN;
    this.toZ = NaN;
    this.left = 0;
  }

  // Moves "shown" towards the server position for an image of dt seconds.
  advance(shown: { x: number; z: number }, serverX: number, serverZ: number, dt: number) {
    if (serverX !== this.toX || serverZ !== this.toZ) {
      this.toX = serverX;
      this.toZ = serverZ;
      this.left = GLIDE_TIME;
    }
    // A fraction of what is left equal to the fraction of the time left: constant speed, arrival right on time.
    const part = dt >= this.left ? 1 : dt / this.left;
    shown.x += (serverX - shown.x) * part;
    shown.z += (serverZ - shown.z) * part;
    this.left = Math.max(0, this.left - dt);
  }
}
