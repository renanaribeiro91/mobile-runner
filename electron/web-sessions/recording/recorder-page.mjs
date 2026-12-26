// @ts-check
import { FPS } from './web-recorder.constants.mjs';

// Runs in a hidden window of our own: draws each frame on a canvas and records it with the browser's MediaRecorder, the same encoder the device screen uses.
export const SETUP = `(() => {
  const canvas = document.createElement('canvas');
  document.body.style.margin = '0';
  document.body.append(canvas);
  const context = canvas.getContext('2d');
  const type = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(item => MediaRecorder.isTypeSupported(item)) ?? '';
  const chunks = [];
  let pending = Promise.resolve();
  let recorder = null;
  const encode = blob => new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] ?? ''); reader.readAsDataURL(blob); });
  window.__runnerRecorder = {
    type,
    async draw(url) {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (!recorder) {
        canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
        context.drawImage(image, 0, 0);
        recorder = new MediaRecorder(canvas.captureStream(${FPS}), { mimeType: type, videoBitsPerSecond: 4000000 });
        recorder.ondataavailable = event => { if (event.data.size) pending = pending.then(() => encode(event.data)).then(base64 => { if (base64) chunks.push(base64); }); };
        recorder.start(1000);
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
    },
    take: () => chunks.splice(0),
    stop: () => new Promise(resolve => {
      if (!recorder || recorder.state === 'inactive') { pending.then(() => resolve(chunks.splice(0))); return; }
      recorder.onstop = () => { setTimeout(() => pending.then(() => resolve(chunks.splice(0))), 0); };
      recorder.stop();
    }),
  };
  return type;
})()`;
