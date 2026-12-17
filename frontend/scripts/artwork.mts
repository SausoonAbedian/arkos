// Rebuilds the homepage artwork from the approved crest. Run from the frontend folder: npm run artwork
// - crest-shapes.json: the crest's own outlines, for the 3D version
// - crest-board.svg:   its circuit board without the frame and the A
// - traces.svg:        the still version of the circuits around it
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { BOARD, growTraces } from "../src/components/hero/traces.ts";

const brand = new URL("../../design/brand/", import.meta.url);
const publicFolder = new URL("../public/", import.meta.url);
const crest = readFileSync(new URL("arkos-crest.svg", brand), "utf8");
const find = (pattern: RegExp) => {
  const match = crest.match(pattern);
  if (!match) throw new Error(`The crest file has changed: ${pattern} not found`);
  return match[1];
};

const shield = find(/<path id="shieldPath" d="([^"]+)"/);
const plates = [...find(/<g id="aMark">([\s\S]*?)<\/g>/).matchAll(/<polygon points="([^"]+)" fill="url\(#(\w+)\)"/g)].map(
  ([, points, tone]) => ({ tone, points: points.split(" ").map((point) => point.split(",").map(Number)) }),
);
writeFileSync(new URL("../src/components/hero/crest-shapes.json", import.meta.url), `${JSON.stringify({ shield, plates })}\n`);

const board = crest
  .replace('viewBox="0 0 400 400"', 'viewBox="0 0 400 400" width="2048" height="2048"')
  .replace(/<g filter="url\(#glow\)">[\s\S]*?<\/g>\s*<\/g>/, "")
  .replace(/<use href="#aMark"[^>]*>/, "")
  .replace(/<g id="aMark">[\s\S]*?<\/g>/, "")
  .replace(/<filter [\s\S]*?<\/filter>/g, "");
writeFileSync(new URL("crest-board.svg", publicFolder), board);

// The still version fades out sooner, and other pages use this picture too, so it doesn't show the whole board.
const picture = { ...BOARD, top: -560, bottom: 1000 };
const width = picture.right - picture.left;
const height = picture.bottom - picture.top;
const traces = growTraces();
const lines = traces.map(({ points }) => `M${points.map(([x, y]) => `${x} ${y}`).join("L")}`).join("");
const pads = traces
  .map(({ points, pad }) => {
    const [x, y] = points[points.length - 1];
    if (pad === "square") return `<rect x="${x - 2.5}" y="${y - 2.5}" width="5" height="5" fill="#C9943F"/>`;
    return `<circle cx="${x}" cy="${y}" r="2.6" fill="${pad === "dot" ? "#C9943F" : "#0B0B0D"}"/>`;
  })
  .join("");
writeFileSync(
  new URL("traces.svg", publicFolder),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${picture.left} ${picture.top} ${width} ${height}" width="${width}" height="${height}" fill="none" stroke="#C9943F" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round"><path d="${lines}"/>${pads}</svg>\n`,
);

copyFileSync(new URL("arkos-crest-1024.png", brand), new URL("../src/components/hero/crest.png", import.meta.url));
for (const file of ["arkos-wordmark.svg", "arkos-mark.svg"]) copyFileSync(new URL(file, brand), new URL(file, publicFolder));
console.log(`${traces.length} traces, ${plates.length} crest plates`);
