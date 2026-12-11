---
"@quartz-community/remark-obsidian": minor
---

Callout metadata: a `|` in a callout's type starts its metadata, as Obsidian reads it. `> [!note|wide]` is a `note` callout whose new `calloutMetadata` field holds `wide`, where `calloutType` used to be `note|wide`. The metadata is written back when formatting, under both presets.
