import fs from "fs";
import path from "path";
import JSZip from "jszip";

const rootDir = path.resolve(import.meta.dirname, "..");
const manifestPath = path.join(rootDir, "komari-theme.json");
const distDir = path.join(rootDir, "dist");
const releaseDir = path.join(rootDir, "release");

function addDirToZip(zipFolder, localDir) {
  const entries = fs.readdirSync(localDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(localDir, entry.name);
    if (entry.isDirectory()) {
      addDirToZip(zipFolder.folder(entry.name), fullPath);
    } else if (entry.isFile()) {
      zipFolder.file(entry.name, fs.readFileSync(fullPath));
    }
  }
}

async function main() {
  if (!fs.existsSync(manifestPath)) {
    throw new Error("Missing komari-theme.json");
  }
  if (!fs.existsSync(distDir)) {
    throw new Error("Missing dist/ directory. Run `npm run build` first.");
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!manifest.name || !manifest.short) {
    throw new Error("komari-theme.json must define `name` and `short`.");
  }

  const indexHtmlPath = path.join(distDir, "index.html");
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error("Missing dist/index.html");
  }
  const indexHtml = fs.readFileSync(indexHtmlPath, "utf8");
  const requiredTokens = [
    "<title>Komari Monitor</title>",
    "A simple server monitor tool.",
    "</head>",
    "</body>",
  ];
  for (const token of requiredTokens) {
    if (!indexHtml.includes(token)) {
      throw new Error(`dist/index.html is missing required Komari placeholder: ${token}`);
    }
  }

  const zip = new JSZip();
  zip.file("komari-theme.json", fs.readFileSync(manifestPath));

  if (manifest.preview) {
    const previewPath = path.join(rootDir, manifest.preview);
    if (fs.existsSync(previewPath)) {
      zip.file(manifest.preview, fs.readFileSync(previewPath));
    } else {
      console.warn(`[warn] preview image not found at ${manifest.preview}`);
    }
  }

  addDirToZip(zip.folder("dist"), distDir);

  const source = new JSZip();
  for (const name of ["src", "scripts"]) addDirToZip(source.folder(name), path.join(rootDir, name));
  // Pack public/ into source.zip excluding large audio binary already bundled in dist/audio/
  const publicSource = source.folder("public");
  for (const entry of fs.readdirSync(path.join(rootDir, "public"), { withFileTypes: true })) {
    if (entry.name === "audio") continue;
    const fullPath = path.join(rootDir, "public", entry.name);
    if (entry.isDirectory()) addDirToZip(publicSource.folder(entry.name), fullPath);
    else if (entry.isFile()) publicSource.file(entry.name, fs.readFileSync(fullPath));
  }
  for (const name of ["index.html", "vite.config.js", "tsconfig.json", "package.json", "package-lock.json",
    "komari-theme.json", "LICENSE", "README.md", "preview.png"]) {
    source.file(name, fs.readFileSync(path.join(rootDir, name)));
  }
  const compression = { type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 } };
  zip.file("dist/source.zip", await source.generateAsync(compression));
  zip.file("LICENSE", fs.readFileSync(path.join(rootDir, "LICENSE")));
  zip.file("README.md", fs.readFileSync(path.join(rootDir, "README.md")));

  fs.mkdirSync(releaseDir, { recursive: true });
  const version = manifest.version || "1.0.0";
  const outName = `${manifest.short}-v${version}.zip`;
  const outPath = path.join(releaseDir, outName);

  const buffer = await zip.generateAsync(compression);
  fs.writeFileSync(outPath, buffer);
  const sizeKb = (buffer.length / 1024).toFixed(1);
  console.log(`[ok] Packaged Komari theme: ${outPath} (${sizeKb} KB)`);
}

main().catch((err) => {
  console.error("[error]", err.message || err);
  process.exit(1);
});
