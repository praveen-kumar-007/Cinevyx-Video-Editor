/// <reference lib="webworker" />
import { probeEncoders } from './encode-probe';

// Asking the encoders what they support blocks the thread that asks, for seconds on a slow device.
// Here that thread is this worker, not the interface.
void probeEncoders().then((support) => {
  postMessage(support);
  close();
});
