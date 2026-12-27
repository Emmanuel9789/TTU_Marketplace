import { readdir, readFile, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";
import { minify } from "html-minifier-terser";

const DIST = fileURLToPath(new URL("../dist/", import.meta.url));

let originalBytes = 0;
let finalBytes = 0;
let processedFiles = 0;

async function processDirectory(directory) {
  const entries = await readdir(directory, {
    withFileTypes: true
  });

  for (const entry of entries) {
    const filePath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      await processDirectory(filePath);
      continue;
    }

    const extension = path.extname(entry.name).toLowerCase();

    if (![".html", ".css", ".js", ".mjs"].includes(extension)) {
      continue;
    }

    const original = await readFile(filePath, "utf8");
    let output;

    if (extension === ".html") {
      output = await minify(original, {
        collapseWhitespace: true,
        conservativeCollapse: true,
        caseSensitive: true,
        keepClosingSlash: true,
        removeComments: false,
        minifyCSS: false,
        minifyJS: false
      });
    } else {
      const result = await transform(original, {
        loader: extension === ".css" ? "css" : "js",
        minifyWhitespace: true,
        minifyIdentifiers: false,
        minifySyntax: false,
        sourcemap: false
      });

      output = result.code;
    }

    await writeFile(filePath, output, "utf8");

    originalBytes += Buffer.byteLength(original);
    finalBytes += Buffer.byteLength(output);
    processedFiles++;

    console.log(`Minified: ${path.relative(DIST, filePath)}`);
  }
}

await access(path.join(DIST, "index.html"));
await processDirectory(DIST);

console.log("\nMinification complete.");
console.log(`Files processed: ${processedFiles}`);
console.log(`Original size: ${originalBytes} bytes`);
console.log(`Final size: ${finalBytes} bytes`);

if (originalBytes > 0) {
  console.log(
    `Reduction: ${((1 - finalBytes / originalBytes) * 100).toFixed(2)}%`
  );
}