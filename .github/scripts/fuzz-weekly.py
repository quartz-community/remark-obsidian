#!/usr/bin/env python3
"""Gather a week of `fuzz.yml` runs into one Markdown report.

Usage: fuzz-weekly.py <runs.json> <reports-dir> <since>

`runs.json` is `gh run list --json databaseId,conclusion,event,createdAt,url`; `reports-dir` holds
one directory per failing run, named by its id, with the artifacts `gh run download` saved. Every
report names its findings as minimal forms, indented and quoted, under the line naming their kind,
so the forms group across runs: one cause found by several runs is one entry.
"""

import json
import os
import re
import sys

LIMIT = 60000  # an issue comment holds 65,536 characters


def main() -> None:
    runs_path, reports_dir, since = sys.argv[1:4]
    runs = json.load(open(runs_path))
    done = [run for run in runs if run["conclusion"] not in ("", None)]
    failed = [run for run in done if run["conclusion"] == "failure"]
    cancelled = [run for run in done if run["conclusion"] == "cancelled"]
    by_id = {str(run["databaseId"]): run for run in runs}

    forms: dict[tuple[str, str], list[str]] = {}
    silent: list[str] = []
    for run in failed:
        run_id = str(run["databaseId"])
        folder = os.path.join(reports_dir, run_id)
        found = False
        for root, _, files in os.walk(folder):
            for name in sorted(files):
                if not name.endswith(".txt"):
                    continue
                source = name.removesuffix("-report.txt")
                # The differential sweeps label a finding by seed space, the invariant and
                # character-class sweeps by the kind line above it (`strict: format: ...`).
                kind = "differential (grammar)" if source == "fuzz" else source
                for line in open(os.path.join(root, name), encoding="utf-8"):
                    line = line.rstrip("\n")
                    if line.startswith("== "):
                        kind = f"differential ({line[3:].strip()})"
                    elif (
                        source in ("invariant", "charclass")
                        and line
                        and not line.startswith(" ")
                        and ":" in line
                    ):
                        kind = f"{source}, " + re.sub(r"\s*\(.*\)$", "", line.strip())
                    match = re.match(r'^ {2}(".*")', line)
                    if match:
                        found = True
                        forms.setdefault((kind, match.group(1)), [])
                        if run_id not in forms[(kind, match.group(1))]:
                            forms[(kind, match.group(1))].append(run_id)
        if not found:
            silent.append(run_id)

    rate = f"{len(failed) / len(done):.1%}" if done else "n/a"
    out = [
        f"## Weekly fuzz report, runs since {since}",
        "",
        f"{len(done)} runs finished: {len(failed)} failed ({rate}), {len(cancelled)} cancelled.",
        "",
    ]
    if forms:
        out += [
            f"### {len(forms)} distinct finding(s)",
            "",
            "Each is a minimal form; the runs that found it link to their logs and artifacts.",
            "",
        ]
        for (kind, form), ids in sorted(forms.items(), key=lambda item: -len(item[1])):
            links = ", ".join(f"[{i}]({by_id[i]['url']})" for i in ids[:5])
            more = f" and {len(ids) - 5} more" if len(ids) > 5 else ""
            out += [f"- **{kind}**, {len(ids)} run(s): {links}{more}", "  ```", f"  {form}", "  ```"]
        out.append("")
    if silent:
        out += [
            f"### {len(silent)} failed run(s) with no finding in their reports",
            "",
            "Usually the runner (a download or a hung job), not the parser; worth a look if many.",
            "",
            ", ".join(f"[{i}]({by_id[i]['url']})" for i in silent),
            "",
        ]
    if not failed:
        out.append("No run failed.")
    text = "\n".join(out)
    if len(text) > LIMIT:
        text = text[:LIMIT] + "\n\n(truncated)"
    sys.stdout.write(text + "\n")


if __name__ == "__main__":
    main()
