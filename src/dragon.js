// Give each moving page fragment a similarly sized share of the ink. Cutting
// by area alone would waste most of the tail and whisker pieces on white.
export function splitInk(pixels, width, height, count) {
  if (!count) return [];
  const stride = width + 1;
  const sums = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      // Drop the almost-white compression noise. Transparent paper lets
      // pieces cross over one another without drawing white boxes.
      const shade = (pixels[i] + 2 * pixels[i + 1] + pixels[i + 2]) / 4;
      pixels[i + 3] *= Math.max(0, 1 - shade / 245);
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 0;
      if (pixels[i + 3]) row++;
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
    }
  }

  // Summed areas make both cropping and finding the median cut inexpensive.
  const ink = (l, t, r, b) => sums[b * stride + r] - sums[b * stride + l]
    - sums[t * stride + r] + sums[t * stride + l];
  const tiles = [];
  function divide(l, t, r, b, n) {
    const total = ink(l, t, r, b);
    while (!ink(l, t, l + 1, b)) l++;
    while (!ink(r - 1, t, r, b)) r--;
    while (!ink(l, t, r, t + 1)) t++;
    while (!ink(l, b - 1, r, b)) b--;
    if (n === 1) {
      tiles.push({ x: l, y: t, width: r - l, height: b - t });
      return;
    }
    const vertical = r - l >= b - t;
    const before = cut => vertical ? ink(l, t, cut, b) : ink(l, t, r, cut);
    const goal = total * Math.floor(n / 2) / n;
    let lo = (vertical ? l : t) + 1;
    let hi = (vertical ? r : b) - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (before(mid) < goal) lo = mid + 1;
      else hi = mid;
    }
    const leftInk = before(lo);
    // Both sides need at least one pixel per assigned fragment, including
    // when a thin line lies directly on the cut.
    const minFirst = Math.max(1, n - (total - leftInk));
    const first = Math.min(leftInk, n - 1, Math.max(minFirst, Math.floor(n / 2)));
    if (vertical) {
      divide(l, t, lo, b, first);
      divide(lo, t, r, b, n - first);
    } else {
      divide(l, t, r, lo, first);
      divide(l, lo, r, b, n - first);
    }
  }
  if (ink(0, 0, width, height) >= count) divide(0, 0, width, height, count);
  return tiles;
}

const cache = new WeakMap();

export function inkAnchors(image, rect, renderScale, count, motif) {
  if (!image || !count) return [];
  let sheet = cache.get(image);
  if (sheet?.count !== count) {
    const atlas = document.createElement("canvas");
    const scale = Math.min(1, (count < 3000 ? 900 : 1536) / Math.max(image.width, image.height));
    const width = Math.round(image.width * scale);
    const height = Math.round(image.height * scale);
    atlas.width = width;
    atlas.height = height;
    const context = atlas.getContext("2d");
    context.drawImage(image, 0, 0, width, height);
    const bitmap = context.getImageData(0, 0, width, height);
    const tiles = splitInk(bitmap.data, width, height, count);
    context.putImageData(bitmap, 0, 0);
    sheet = { atlas, tiles, count };
    cache.set(image, sheet);
  }

  const { atlas, tiles } = sheet;
  const dpr = atlas.width * renderScale / rect.width;
  // Sample a little past the cut at the same scale. This keeps neighboring
  // brush strokes joined during sub-pixel drift without stretching them.
  const pad = 0.55;
  // Filter the full drawing once before cutting on narrow screens. Sampling
  // a large source one tiny tile at a time drops the hairline whiskers.
  const cssWidth = rect.width / renderScale;
  let paper = image;
  if (image.width > cssWidth * 2) {
    paper = document.createElement("canvas");
    paper.width = Math.ceil(cssWidth);
    paper.height = Math.round(image.height * paper.width / image.width);
    const ctx = paper.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, paper.width, paper.height);
    if (motif === "dragon") {
      ctx.globalCompositeOperation = "multiply";
      ctx.drawImage(image, 0, 0, paper.width, paper.height);
    }
  }
  const paperDpr = paper.width / cssWidth;
  return tiles.map(({ x, y, width, height }) => ({
    x: rect.x / renderScale + (x + width / 2) / dpr,
    y: rect.y / renderScale + (y + height / 2) / dpr,
    motif,
    tile: {
      atlas, dpr, paper, paperDpr,
      x: x / dpr - pad, y: y / dpr - pad,
      width: width / dpr + 2 * pad, height: height / dpr + 2 * pad,
    },
  }));
}
