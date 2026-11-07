// @tensorflow-models/pose-detection imports MediaPipe's BlazePose runtime for its
// "mediapipe" backend. The room monitor only uses MoveNet on TensorFlow.js, so this
// stub stands in for that package and keeps ~1 MB of unused code out of the bundle.
export class Pose {
  constructor() {
    throw new Error('MediaPipe BlazePose runtime is not bundled; use MoveNet.');
  }
}
export const VERSION = 'stub';
