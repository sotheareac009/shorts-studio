// The banner of whatever a film promotes: a roll-up on its foot with the real picture and the name, or the
// film-maker's own design in its own shape, on two posts when it is a wide one.
//
//   import { promoStand } from "./promo";
//   const stand = promoStand();           // front towards +z, feet at y = 0
//   stand.position.set(1.6, groundY, 0);
//   root.add(stand);
//
// PROMO_STAND says how big it is, in metres. It is the film-maker's own: place it, turn it, and change nothing on it.
import * as THREE from "three";
import { NAME, PICTURE, SIZE, WHOLE } from "./promoPicture";

export const PROMO_STAND = { w: SIZE.w, h: SIZE.h };
const W = 720, H = 1440;
/** From one line of the name to the next: Khmer stacks letters above and below. */
const STEP = 1.45;
const FONT = '"Promo", "Noto Sans Khmer", "Khmer Sangam MN", "Khmer MN", "Arial Black", Arial, sans-serif';

// The captions' own heavy letters, put here with the picture. Without them the computer's are used.
await new FontFace("Promo", "url(assets/promo-font.ttf)").load().then((f) => document.fonts.add(f), () => undefined);

/** Read before the first frame, so that no frame is drawn without it. */
const picture = PICTURE ? await (async () => { const im = new Image(); im.src = PICTURE; await im.decode(); return im; })() : null;

/** The picture's own strongest colour, dark enough for white letters, so the banner belongs to the product. */
const accent = (): string => {
  const c = new THREE.Color("#c8322a"), hsl = { h: 0, s: 0, l: 0 };
  if (picture) {
    const cv = document.createElement("canvas"); cv.width = cv.height = 24;
    const g = cv.getContext("2d")!; g.drawImage(picture, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data, sum = [0, 0, 0]; let all = 0;
    for (let i = 0; i < d.length; i += 4) {
      const top = Math.max(d[i], d[i + 1], d[i + 2]), k = ((top - Math.min(d[i], d[i + 1], d[i + 2])) / 255) ** 2;
      all += k; for (let j = 0; j < 3; j++) sum[j] += d[i + j] * k;
    }
    if (all > 4) c.setRGB(sum[0] / all / 255, sum[1] / all / 255, sum[2] / all / 255, THREE.SRGBColorSpace);
  }
  c.getHSL(hsl, THREE.SRGBColorSpace);
  return "#" + c.setHSL(hsl.h, Math.max(0.55, hsl.s), Math.min(0.36, Math.max(0.24, hsl.l)), THREE.SRGBColorSpace).getHexString(THREE.SRGBColorSpace);
};

/** The name in as few lines as it takes to be big, broken between words. */
const lines = (g: CanvasRenderingContext2D, most: number, rows: number, high: number, from: number): { text: string[]; size: number } => {
  // At its spaces while that is big enough to read, and inside a long Khmer word only when it is not.
  const apart = NAME.split(/(?<= )/), inside = [...new Intl.Segmenter("km", { granularity: "word" }).segment(NAME)].map((one) => one.segment);
  for (let size = from, words = apart; ; size -= 4) {
    if (size < 76 && words === apart) { words = inside; size = from; }
    g.font = `900 ${size}px ${FONT}`;
    const text = [""];
    for (const word of words) {
      if (g.measureText((text[text.length - 1] + word).trim()).width > most && text[text.length - 1].trim()) text.push("");
      text[text.length - 1] += word;
    }
    const cut = text.map((one) => one.trim());
    if (size <= 28 || (cut.length <= rows && cut.length * size * STEP <= high && cut.every((one) => g.measureText(one).width <= most))) return { text: cut, size };
  }
};

/** Their own design, whole. White shows only beside one longer than a banner can be. */
const show = (cv: HTMLCanvasElement, im: HTMLImageElement) => {
  const k = 1400 / Math.max(SIZE.w, SIZE.panel);
  cv.width = Math.round(SIZE.w * k); cv.height = Math.round(SIZE.panel * k);
  const g = cv.getContext("2d")!; g.fillStyle = "#ffffff"; g.fillRect(0, 0, cv.width, cv.height);
  const s = Math.min(cv.width / im.width, cv.height / im.height), near = Math.abs(cv.width / im.width / (cv.height / im.height) - 1) < 0.03;
  const w = near ? cv.width : im.width * s, h = near ? cv.height : im.height * s;
  g.drawImage(im, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
};

const paint = () => {
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  if (picture && WHOLE) { show(cv, picture); return asTexture(cv); }
  const g = cv.getContext("2d")!, col = accent();
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H);
  g.fillStyle = col; g.fillRect(0, 0, W, 46);
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#ffffff";
  const foot = picture ? 380 : H - 46;
  g.fillStyle = col; g.fillRect(0, H - foot, W, foot);
  if (!picture) {   // Nothing but a name: rays behind it and a frame around it.
    g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip(); g.fillStyle = "rgba(255,255,255,0.09)";
    for (let i = 0; i < 14; i++) { const a = (i * Math.PI) / 7; g.beginPath(); g.moveTo(W / 2, H / 2); g.arc(W / 2, H / 2, H, a, a + Math.PI / 14); g.fill(); }
    g.restore(); g.strokeStyle = "#ffffff"; g.lineWidth = 10; g.strokeRect(34, 34, W - 68, H - 68); g.fillStyle = "#ffffff";
  }
  if (picture) {
    const bw = W - 60, bh = H - 46 - foot - 60, k = Math.min(bw / picture.width, bh / picture.height);
    g.drawImage(picture, (W - picture.width * k) / 2, 76 + (bh - picture.height * k) / 2, picture.width * k, picture.height * k);
  }
  const { text, size } = lines(g, picture ? W - 90 : W - 140, picture ? 3 : 5, foot - 50, picture ? 150 : 190);
  g.font = `900 ${size}px ${FONT}`; g.fillStyle = "#ffffff";
  const step = size * STEP, mid = H - foot / 2;
  text.forEach((one, i) => g.fillText(one, W / 2, mid + (i - (text.length - 1) / 2) * step));
  return asTexture(cv);
};
const asTexture = (cv: HTMLCanvasElement) => {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  return t;
};
let face: THREE.CanvasTexture | null = null;

/** One banner. As many as wanted may stand about; they share the picture. */
export const promoStand = (): THREE.Group => {
  const { w, h, panel: tall, wide } = SIZE, up = h - tall;
  const g = new THREE.Group();
  const metal = new THREE.MeshLambertMaterial({ color: "#aeb4bf" });
  const back = new THREE.Mesh(new THREE.BoxGeometry(w, tall, 0.03), new THREE.MeshLambertMaterial({ color: "#e9e9ec" }));
  back.position.set(0, up + tall / 2, -0.018);
  // Lit by nothing: a product has the colours it has, in the shade as well.
  const front = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.02, tall - 0.02), new THREE.MeshBasicMaterial({ map: (face ??= paint()), color: 0xe6e6e6 }));
  front.position.set(0, up + tall / 2, 0.004);
  const feet: THREE.Mesh[] = [];
  if (wide) for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, h, 0.05), metal); post.position.set(side * (w / 2 - 0.16), h / 2, -0.06);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.5), metal); plate.position.set(side * (w / 2 - 0.16), 0.025, -0.06);
    feet.push(post, plate);
  } else { const foot = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, up, 0.26), metal); foot.position.set(0, up / 2, 0); feet.push(foot); }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.05, 0.06), metal);
  bar.position.set(0, h, -0.01);
  g.add(back, front, bar, ...feet);
  for (const one of [back, bar, ...feet]) { one.castShadow = true; one.receiveShadow = true; }
  return g;
};
