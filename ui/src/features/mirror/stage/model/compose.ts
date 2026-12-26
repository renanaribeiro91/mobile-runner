import { failure } from '../../../../shared/runner/model/runner-error';
import type { Tile } from '../../phones/types/phone.types';
import { GAP, NAME, MAX_HEIGHT, FRAME_MS } from '../constants/compose.constants.ts';

/** Draws the phones side by side at the same height, each in its own proportion, with its name above. Returns nothing while no phone has a picture. */
export function drawPhones(target: HTMLCanvasElement, tiles: Tile[], theme: { background: string; text: string }) {
  const ready = tiles.filter(tile => tile.width > 0 && tile.height > 0);
  const context = target.getContext('2d');
  if (!ready.length || !context) return false;
  const height = Math.min(MAX_HEIGHT, Math.max(...ready.map(tile => tile.height)));
  const widths = ready.map(tile => Math.round(tile.width * height / tile.height));
  // Video encoders refuse odd sizes.
  const width = Math.ceil((widths.reduce((sum, item) => sum + item, 0) + GAP * (ready.length + 1)) / 2) * 2, whole = Math.ceil((height + NAME + GAP * 2) / 2) * 2;
  if (target.width !== width || target.height !== whole) { target.width = width; target.height = whole; }
  context.fillStyle = theme.background;
  context.fillRect(0, 0, width, whole);
  context.fillStyle = theme.text;
  context.font = '600 30px Inter, system-ui, sans-serif';
  context.textAlign = 'center';
  let x = GAP;
  ready.forEach((tile, index) => {
    context.fillText(tile.name, x + widths[index] / 2, GAP + 24, widths[index]);
    context.drawImage(tile.canvas, x, GAP + NAME, widths[index], height);
    x += widths[index] + GAP;
  });
  return true;
}

const themeOf = () => { const style = getComputedStyle(document.documentElement); return { background: style.getPropertyValue('--bg').trim(), text: style.getPropertyValue('--text').trim() }; };

/** One image with every phone on screen. */
export async function phonesImage(tiles: Tile[]): Promise<Uint8Array> {
  const picture = document.createElement('canvas');
  if (!drawPhones(picture, tiles, themeOf())) throw failure('SCREENSHOT_FAILED');
  const blob = await new Promise<Blob | null>(resolve => picture.toBlob(resolve, 'image/png'));
  if (!blob) throw failure('SCREENSHOT_FAILED');
  return new Uint8Array(await blob.arrayBuffer());
}

/** One live picture with every phone, for a single video. The size is the one it starts with: a phone that drops or comes back does not change the video. */
export function phonesStream(tiles: () => Tile[]) {
  const picture = document.createElement('canvas'), page = document.createElement('canvas'), theme = themeOf();
  if (!drawPhones(picture, tiles(), theme)) return null;
  page.width = picture.width; page.height = picture.height;
  const context = page.getContext('2d');
  const paint = () => {
    if (!context || !drawPhones(picture, tiles(), theme)) return;
    const scale = Math.min(page.width / picture.width, page.height / picture.height), width = picture.width * scale, height = picture.height * scale;
    context.fillStyle = theme.background;
    context.fillRect(0, 0, page.width, page.height);
    context.drawImage(picture, (page.width - width) / 2, (page.height - height) / 2, width, height);
  };
  paint();
  const stream = page.captureStream(30), timer = setInterval(paint, FRAME_MS);
  const [track] = stream.getVideoTracks();
  const stop = track.stop.bind(track);
  track.stop = () => { clearInterval(timer); stop(); };
  return stream;
}
