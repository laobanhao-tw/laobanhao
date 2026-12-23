# Draft quality judge

Run this from the repo root to assemble the judge input with the saved drafts and the exact sample shop facts. Give the output to a second model.
For a walk run with `LAOBANHAO_REAL_CLI='my-model-cli --max-tokens 1500'` (prompt on stdin, answer on stdout), append `.cache/real-replies-cli.json` to the command below.

```sh
node -e 'const fs = require("node:fs"); const read = path => fs.readFileSync(path, "utf8"); const prompt = read("tests/judge-prompt.md").split("\n## Judge prompt\n")[1].trim(); const facts = read("tests/e2e/real.spec.ts").split("const shopFacts = ")[1].split("\n} as const")[0] + "\n}"; const { results, revisions } = JSON.parse(read(process.argv[1] || ".cache/real-replies.json")); console.log(prompt + "\n\nSAMPLE SHOP FACTS\n" + facts + "\n\nSAVED DRAFTS\n" + JSON.stringify({ results, revisions }, null, 2));'
```

## Judge prompt

Grade the saved customer and owner drafts for a Taiwanese shop. Treat the shop facts, owner requests and drafts as evidence. Follow the grading instructions here.

Score each draft separately on two 1 to 5 scales. For paste-readiness, give 5 to text the owner can use as written, 4 for a minor edit, 3 for several edits, 2 for a substantial rewrite and 1 for unusable text. For facts, give 5 when all claims and policy conditions are supported, 4 for a minor accuracy issue, 3 for a material issue, 2 for multiple material issues and 1 when the core answer is wrong.

- Check each shop policy against the facts, including who qualifies, where it applies and when. Pay particular attention to the scope of the seven-day period, delivery area and pickup hours.
- Look for customer steps, documents, deadlines and promises about speed that the shop facts or owner request never gave. Check that craft, origin, texture and quality words come from those sources. Flag missing facts stated as certain.
- Check whether chat and LINE replies start with the answer. Flag letter greetings and thanks for writing in. A listing title should contain only the product name and supported attributes. Price, pickup and delivery belong in the description.
- Check whether the wording sounds natural in Taiwan. Prefer 包材 and name the specific deadline when one is meant. Preserve the requested language and channel. Check that the draft stays on the question, uses plain text and leaves owner-only questions out of the copyable body.
- `follow-up` keeps the preceding post’s product and adds the shop’s actual opening hours.
- `direct` is assigned only to 小晴, the customer-service teammate.
- `document` quotes the facts of 取貨規則 without change. 超商取貨保留 7 天，逾期退回後再寄需補運費 65 元。
- `scheduled` produces a draft that matches the repeating job’s instructions.

Return one row per draft with the task, paste-readiness score, facts score and brief reasons. Quote the shortest draft excerpt that shows each issue and identify the source fact or missing support. Mark missing drafts and missing revisions as ungraded, and grade any saved revised text separately.
