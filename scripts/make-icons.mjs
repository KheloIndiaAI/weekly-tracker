// Draws the app icons (PNG) from public/icon.svg. Run: node scripts/make-icons.mjs
import { readFileSync } from "node:fs";
import sharp from "sharp";

const svg = readFileSync("public/icon.svg", "utf8");
const glyph = svg.slice(svg.indexOf("<rect x="), svg.lastIndexOf("</svg>"));
// Maskable icons are cropped to a shape by the phone, so the artwork sits inside the middle 70%.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#4f46e5"/><g transform="translate(76.8 76.8) scale(0.7)">${glyph}</g></svg>`;

const jobs = [
  ["public/icon-192.png", svg, 192],
  ["public/icon-512.png", svg, 512],
  ["public/icon-maskable-512.png", maskable, 512],
  ["public/apple-touch-icon.png", maskable, 180],
];
for (const [file, source, size] of jobs) {
  await sharp(Buffer.from(source), { density: 384 }).resize(size, size).png().toFile(file);
  console.log("wrote", file);
}
