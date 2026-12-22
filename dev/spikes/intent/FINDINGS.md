# Intent by local embeddings: measured, not adopted

Question: should the front desk read a message's intent (review, revise, implement, explain, ship, plan, other) with a
local sentence-embedding step ("semantic routing", `@huggingface/transformers`) instead of the regex in
`server/frontDesk.ts` (`intentOf`)?

Rule set before measuring: adopt only if accuracy beats the regex by 5 points or more, a warm message takes under
50 ms, and it runs in the project's Docker base image.

## Numbers (2026-12-23, Apple silicon, node 24; `measure.ts`, `data.json`)

180 sentences, 121 as examples and 59 held out (every third of each intent; 8 of the held-out ones German). The
classifier is the nearest example by cosine.

| | regex `intentOf` | all-MiniLM-L6-v2 (q8) | paraphrase-multilingual-MiniLM-L12-v2 (q8) |
|---|---|---|---|
| accuracy, held out | **62.7%** (37/59) | 47.5% (28/59) | 54.2% (32/59) |
| German, held out | n/a | 3/8 | 4/8 |
| cold load, files on disk | 0 | 89 ms (+87 ms import) | 590 ms (+87 ms import) |
| first load with download | 0 | 5.0 s | 20.2 s |
| warm, per message | under 0.1 ms | 1.5 ms median, 2.2 ms p95 | 2.6 ms median, 7.9 ms p95 |
| embedding the 121 examples | n/a | 117 ms | 227 ms |
| model files | 0 | 23 MB | 129 MB |
| installed package | 0 | 487 MB (onnxruntime-node 292 MB, onnxruntime-web 141 MB) | same |

Docker base (`node:26.12.1-bookworm-slim`, arm64, a throwaway `docker run --rm`): `npm i @huggingface/transformers`
exits 0 (475 MB), the L6 model loads and embeds (384 dimensions), 3.5 ms per warm message. Not tried on amd64.

## Decision

Not adopted. Speed and the base image pass; accuracy fails: the embeddings are 8 to 15 points *below* the regex, where
the rule asked for 5 above. Short orders differ by one verb ("review it" / "merge it" / "plan it"), and a general
sentence model puts them close together by their shared words ("the stack", "this PR") rather than by that verb. It
would also add about 490 MB to the image and a download on first use.

What would change the answer: several hundred labelled messages from real use (then a small classifier on the
embeddings, not nearest-example, is worth measuring again with this script).

Caveat: the sentences were written and labelled by the author of the regex, so the regex's 62.7% is, if anything,
flattering to it; the regex's own misses (printed by the script) are mostly verbs it does not list, and unsure
messages go to the small model anyway.

## Run it

    mkdir /tmp/hf && npm i --prefix /tmp/hf @huggingface/transformers
    SPIKE_MODULES=/tmp/hf node dev/spikes/intent/measure.ts

About 30 s the first time (two downloads), 2 s after. Without `SPIKE_MODULES` it prints the regex's score only.
