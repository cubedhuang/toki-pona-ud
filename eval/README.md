# Evaluation

A test suite of constructions, checked in two phases.

1. **Development.** For each construction in `constructions.ts`, pick an attested sentence in the viewer (`/cases/<id>`), correct the parse on its review page and save it as gold. Gold items go to `gold/dev.conllu`, and the case page shows whether the current parser agrees with each. Change the parser and converter until it does.
2. **Evaluation.** Once the parser and converter are frozen, draw the held-out sample and review it:

    ```sh
    pnpm parse                        # data/poki/parsed from the current parser
    node eval/sample.ts --seed <N>    # eval/sample.json: 3 sentences per construction
    ```

    The sample leaves out gold sentences and repeated texts. Review each sentence in the viewer: mark wrong words with their correct head, relation or UPOS, and give a verdict. Reviews go to `reviews/<sent_id>.json`.

Constructions are found from tokens alone (`constructions.ts`), never from a parse, so a sentence the parser gets wrong is still reviewed as a case of its construction. A candidate that turns out not to contain the construction gets the verdict "Not a case".

`node eval/classify.ts` (or `pnpm cases`) prints how many sentences each construction has and how many of them parse.
