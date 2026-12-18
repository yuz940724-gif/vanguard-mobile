// Original-mode assets prepared by dev/mobilePack.mjs. All paths remain relative to the site.
type Index = Record<string, [number, number]>;
const decoder = new TextDecoder();
let field: Uint8Array;
let directory: Index;
export const packaged = () => !!directory;
const cache = new Map<string, Promise<string>>();
export async function loadField() {
  const response = await fetch('./field.bin');
  if (!response.ok) throw Error('资源加载失败，请刷新重试');
  if (!window.DecompressionStream) throw Error('请使用新版 Safari 或 Chrome 打开');
  const b = new Uint8Array(
    await new Response(response.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  );
  const nl = b.indexOf(10);
  directory = JSON.parse(decoder.decode(b.subarray(0, nl)));
  field = b.subarray(nl + 1);
}
function getPart(key: string) {
  const slice = directory[key];
  if (!slice) throw Error('缺少数据 ' + key);
  return field.subarray(slice[0], slice[0] + slice[1]);
}
export function packed(path: string) {
  return Promise.resolve(new Response(getPart(path.replace('/assets/', '')).slice()));
}
async function blobUrl(key: string) {
  const part = getPart(key);
  if (part[0] !== 87)
    return URL.createObjectURL(
      new Blob([part.slice()], {
        type: key.startsWith('cameo/') ? 'image/png' : 'application/octet-stream',
      })
    );
  const end = part.indexOf(10) + 1;
  const bmp = await createImageBitmap(new Blob([part.slice(end)], { type: 'image/webp' }));
  const cvs = document.createElement('canvas');
  cvs.width = bmp.width;
  cvs.height = bmp.height;
  const ctx = cvs.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const pix = ctx.getImageData(0, 0, cvs.width, cvs.height).data;
  cvs.width = cvs.height = 1;
  return URL.createObjectURL(new Blob([part.slice(1, end), pix]));
}
export function resource(key: string) {
  if (!cache.has(key)) cache.set(key, blobUrl(key));
  return cache.get(key)!;
}
export function releaseTextures() {
  for (const [key, promise] of cache)
    if (!key.startsWith('cameo/')) {
      void promise.then((url) => URL.revokeObjectURL(url));
      cache.delete(key);
    }
}
