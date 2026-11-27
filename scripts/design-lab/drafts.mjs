// Regenerate all six Markdown drafts from the same text the offline gallery uses.
import fs from "node:fs";
import path from "node:path";
import "../../docs/design-lab/page-copy.js";
const root = path.resolve(import.meta.dirname, "../../docs/design-lab");
const { concepts, scenes, ...copy } = globalThis.capsuleDesign;
for (const concept of concepts)
  for (const lang of ["en", "zh"]) {
    const c = copy[lang];
    const lines = ["[English](README.md) | [简体中文](README.zh-CN.md)", ""];
    for (const [i, scene] of scenes.entries())
      lines.push(
        (i ? "## " : "# ") + concept.titles[lang][i],
        "",
        c.descriptions[i],
        "",
        "![" + c.alt[i] + "](" + scene + "-" + lang + ".webp)",
        "",
      );
    lines.push(
      "## " + c.quick,
      "",
      c.start,
      "",
      "```text",
      ...c.steps,
      "```",
      "",
      c.after,
      "",
      "<details>",
      "<summary>" + c.more + "</summary>",
      "",
      c.extra,
      "",
      "[" +
        c.matrix +
        "](../../MIGRATION-MATRIX.md) · [" +
        c.dialects +
        "](../../BUILTIN-TOOL-DIALECTS.md) · [" +
        c.policy +
        "](../../WORKSPACE-POLICY.md)",
      "",
      "</details>",
      "",
      "_" + c.note + "_",
      "",
    );
    fs.writeFileSync(
      path.join(
        root,
        concept.dir,
        lang === "en" ? "README.md" : "README.zh-CN.md",
      ),
      lines.join("\n"),
    );
  }
