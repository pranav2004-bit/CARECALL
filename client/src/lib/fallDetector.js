/**
 * Fall detection from body keypoints (MoveNet's 17-point skeleton), frame by frame.
 *
 * A fall is a *fast* drop of the torso that ends with the body near horizontal and the
 * person staying down. Each part rules out a common false alarm:
 *  - sitting down drops the torso but keeps it upright;
 *  - lying down in bed ends horizontal but happens slowly;
 *  - bending to pick something up is fast but the person is back up within seconds.
 * Pure logic so it can be checked without a camera.
 */

export const FALL_RULES = {
  dropWindowMs: 1500, // the torso must fall within this time…
  minDrop: 0.18, // …by at least this share of the frame height
  horizontalDeg: 55, // and end up at least this far from vertical
  stayDownMs: 3000, // and stay down this long
  uprightDeg: 35, // back below this angle counts as "got up"
  minScore: 0.3, // keypoint confidence needed
};

const point = (kps, name) => kps.find((k) => k.name === name && (k.score ?? 1) >= FALL_RULES.minScore);

/** Torso centre (normalised 0–1 from top) and angle from vertical in degrees, or null. */
export function torsoPose(keypoints, height) {
  const ls = point(keypoints, 'left_shoulder');
  const rs = point(keypoints, 'right_shoulder');
  const lh = point(keypoints, 'left_hip');
  const rh = point(keypoints, 'right_hip');
  const s = ls && rs ? { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 } : ls || rs;
  const h = lh && rh ? { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 } : lh || rh;
  if (!s || !h) return null;
  const dx = Math.abs(s.x - h.x);
  const dy = Math.abs(s.y - h.y);
  if (dx + dy < 1) return null;
  return { cy: (s.y + h.y) / 2 / height, angle: (Math.atan2(dx, dy) * 180) / Math.PI };
}

export class FallDetector {
  constructor(rules = FALL_RULES) {
    this.rules = rules;
    this.history = []; // { t, cy, angle }
    this.state = 'watching'; // watching → possible → fallen
    this.possibleSince = null;
    this.downCy = null;
  }

  reset() {
    this.history = [];
    this.state = 'watching';
    this.possibleSince = null;
    this.downCy = null;
  }

  /** Feed one frame. Returns { state, pose, fall } where fall is true once, when confirmed. */
  update(t, keypoints, height) {
    const r = this.rules;
    const pose = torsoPose(keypoints, height);
    if (!pose) return { state: this.state, pose: null, fall: false };
    this.history.push({ t, ...pose });
    while (this.history.length && t - this.history[0].t > r.dropWindowMs) this.history.shift();

    if (this.state === 'watching') {
      const highest = Math.min(...this.history.map((h) => h.cy));
      if (pose.cy - highest >= r.minDrop && pose.angle >= r.horizontalDeg) {
        this.state = 'possible';
        this.possibleSince = t;
        this.downCy = pose.cy;
      }
      return { state: this.state, pose, fall: false };
    }

    if (this.state === 'possible') {
      const gotUp = pose.angle < r.uprightDeg && pose.cy < this.downCy - r.minDrop / 2;
      if (gotUp) {
        this.reset();
        return { state: this.state, pose, fall: false };
      }
      if (t - this.possibleSince >= r.stayDownMs) {
        this.state = 'fallen';
        return { state: this.state, pose, fall: true };
      }
      return { state: this.state, pose, fall: false };
    }

    // fallen: stays fallen until the caller resets (after "I'm OK" or once the alert is sent).
    return { state: this.state, pose, fall: false };
  }
}
