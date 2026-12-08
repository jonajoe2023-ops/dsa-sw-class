import { writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openApiDocument } from "../src/http/openapi.js";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputPath = resolve(projectRoot, "docs/openapi.json");
await writeFile(outputPath, `${JSON.stringify(openApiDocument, null, 2)}\n`);
console.log(`Wrote ${outputPath}`);
