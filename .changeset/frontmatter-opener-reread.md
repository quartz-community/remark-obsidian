---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a first line of `---` with trailing whitespace no longer stops a quote below it from interrupting a paragraph (`--- ` / `x` / `>y` read one paragraph, a defect of `micromark-extension-frontmatter`): the whole note is read again without frontmatter.
