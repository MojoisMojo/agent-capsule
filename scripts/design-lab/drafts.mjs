// Run from any directory to rebuild the six offline Markdown previews.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import "../../docs/design-lab/page-copy.js";

const root = resolve(import.meta.dirname, "../../docs/design-lab");
const { concepts, scenes, ...translations } = globalThis.capsuleDesign;
for (const concept of concepts) {
  const dir = join(root, concept.dir);
  mkdirSync(dir, { recursive: true });
  for (const lang of ["en", "zh"]) {
    const copy = translations[lang];
    const blocks = ["[English](README.md) | [简体中文](README.zh-CN.md)"];
    scenes.forEach((scene, i) => {
      blocks.push((i === 0 ? "# " : "## ") + copy.titles[i], copy.descriptions[i],
        `![${copy.alt[i]}](${scene}-${lang}.webp)`);
    });
    blocks.push("## " + copy.quick, copy.steps.map((t, i) => `${i + 1}. ${t}`).join("\n"),
      "<details>\n<summary>" + copy.more + "</summary>",
      "\x60\x60\x60sh\n" + copy.cli.join("\n") + "\n\x60\x60\x60", copy.mechanism, copy.perf,
      `[${copy.receipt}](../../../benchmark/capabilities/warm-trials.json) · [${copy.matrix}](../../MIGRATION-MATRIX.md)`,
      "</details>", "_" + copy.note + "_");
    writeFileSync(join(dir, lang === "en" ? "README.md" : "README.zh-CN.md"), blocks.join("\n\n") + "\n");
  }
}
