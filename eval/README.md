# Evaluation

A test suite of constructions, checked in two phases.

1. **Development.** For each construction in `constructions.ts`, pick an attested sentence in the viewer (`/cases/<id>`), correct the parse on its review page and save it as gold. Gold items go to `gold/dev.conllu`, and the case page shows whether the current parser agrees with each. Change the parser and converter until it does.
2. **Evaluation.** Once the parser and converter are frozen, draw the held-out sample and review it:

    ```sh
    pnpm parse                        # data/poki/parsed from the current parser
    node eval/sample.ts --seed <N>    # eval/sample.json: 3 sentences per construction, 100 at random
    ```

    The sample has two parts, and both leave out gold sentences and repeated texts:

    - **By construction** (`/cases`): 3 sentences of each construction, showing which constructions the parser handles. Rare constructions get as many sentences as common ones, so this part can't give accuracy over the corpus.
    - **At random** (`/sample`): 100 sentences drawn uniformly from the corpus, for per-token accuracy. Sentences that repeat a word five or more times in a row (_ike ike ike ike ike_) aren't drawn.

    Review each sentence in the viewer: mark wrong words with their correct head, relation or UPOS, and give a verdict. Reviews go to `reviews/<sent_id>.json`. A "Correct" or "Errors" review also saves the tree it approves, so that any version of the parser can be scored against it.
3. **Scoring.** Score the random part:

    ```sh
    node eval/score.ts --on sample
    node eval/score.ts --on sample --parser ../old/parser/dist/index.js --parser parser/dist/index.js
    ```

    This prints UPOS, UAS and LAS, with 95% intervals from resampling whole sentences. A version that doesn't parse a sentence gets all of its tokens wrong. Sentences reviewed as "Should parse" have no tree, so they only count towards how many sentences each version parses; "Ill-formed" ones are left out. Given two versions, it also prints the difference between them, which is measured more precisely than either score because both are scored on the same sentences. Without `--on sample`, it scores the development gold items, which shows which decisions a version implements but isn't an evaluation.

    To score one round, pass `--round N`.

    You are correcting the parser's own output, which tends to make you accept it. Score strictly. As a check, annotate a few sentences without looking at the parse and compare.

4. **More rounds.** To grow the set of hand-checked trees, draw another 100 at random:

    ```sh
    node eval/sample.ts --round --seed <M>
    ```

    A round leaves out the gold items, every earlier round and their repeated texts, so all the rounds together are still one uniform sample. It is added to `/sample` and leaves the construction sample alone. Each round is held out only from the parser as it was when it was drawn: commit the parser first, review the round, score it with `--round N` against that commit, and only then change the parser for it.

Constructions are found from tokens alone (`constructions.ts`), never from a parse, so a sentence the parser gets wrong is still reviewed as a case of its construction. A candidate that turns out not to contain the construction gets the verdict "Not a case".

`node eval/classify.ts` (or `pnpm cases`) prints how many sentences each construction has and how many of them parse.
