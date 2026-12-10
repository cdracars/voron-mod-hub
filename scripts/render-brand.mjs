import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { fileURLToPath } from "node:url";

const logo = await readFile(new URL("../public/logo.svg", import.meta.url));
await sharp(logo).resize(1100, 256).png()
  .toFile(fileURLToPath(new URL("../public/logo.png", import.meta.url)));

const embeddedLogo = `data:image/svg+xml;base64,${logo.toString("base64")}`;
const social = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#202321"/>
  <image href="${embeddedLogo}" x="76" y="88" width="825" height="192"/>
  <g font-family="Arial, Helvetica, sans-serif">
    <text x="80" y="376" fill="#f7f7f2" font-size="44" font-weight="700">Find community-made mods for your printer.</text>
    <text x="80" y="434" fill="#c6c8c6" font-size="28">Search the VoronUsers catalog by name, creator or printer.</text>
    <text x="80" y="560" fill="#c6c8c6" font-size="22">An independent community project</text>
  </g>
</svg>
`;
await writeFile(new URL("../public/social-preview.svg", import.meta.url), social);
await sharp(Buffer.from(social)).png()
  .toFile(fileURLToPath(new URL("../public/social-preview.png", import.meta.url)));
