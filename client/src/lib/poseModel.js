/**
 * Lazily loads MoveNet (single-pose, Lightning) on the TensorFlow.js WebGL backend.
 * Weights download from TensorFlow Hub on first use and are then cached by the browser,
 * unless VITE_MOVENET_URL points at a self-hosted copy of model.json.
 */
const MODEL_URL = import.meta.env.VITE_MOVENET_URL || undefined;

export async function loadPoseDetector() {
  const tf = await import('@tensorflow/tfjs-core');
  await import('@tensorflow/tfjs-backend-webgl');
  await import('@tensorflow/tfjs-converter');
  await tf.setBackend('webgl');
  await tf.ready();
  const pd = await import('@tensorflow-models/pose-detection');
  return pd.createDetector(pd.SupportedModels.MoveNet, {
    modelType: pd.movenet.modelType.SINGLEPOSE_LIGHTNING,
    ...(MODEL_URL ? { modelUrl: MODEL_URL } : {}),
  });
}
