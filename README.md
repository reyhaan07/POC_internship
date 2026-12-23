# Trial Feasibility Simulator

**Problem statement 4: Patient–Trial Matching for Feasibility.** Screening eligibility criteria against patient data to estimate clinical trial cohort feasibility.

In one question: can this trial find enough patients?

## How it works

1. **Read the rules.** Paste trial text in normal sentences. Each condition becomes a rule a computer can check.
2. **Check every patient.** Each patient passes, fails or is unclear. Missing data is never guessed.
3. **Count.** The tool shows how many patients qualify, and how many each rule costs.
4. **Agent loop.** If there are too few patients, the agent suggests one change and asks yes or no.
   - Yes: the change is applied and the simulation runs again.
   - No: the agent looks for a smaller or different change.
   - It ends when there are enough patients, when no allowed change helps, or when you press Stop.

Rules about illnesses, pregnancy, sex, kidney function and haemoglobin start locked, and so does any medicine the trial requires. The agent cannot touch a locked rule. The limits and locks are our own defaults, not medical advice. A doctor must approve every change.

### Example

> Adults 18–75 with type 2 diabetes, on stable metformin for at least 90 days, HbA1c 7.5–10.5%. Exclude eGFR below 45 or prior pancreatitis.

becomes six rules: age 18 to 75, has type 2 diabetes, has taken metformin for 90 days or more, HbA1c 7.5 to 10.5, eGFR 45 or more, never had pancreatitis. The page then shows, person by person, which rules are met, not met or unclear.

Illnesses outside the built-in list are matched by name against every condition in the patient records.

## Run it

```
cd web
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Files

| Path | What it is |
|---|---|
| `web/engine.js` | Rule reader, simulator and agent |
| `web/index.html` | The page |
| `web/patients.csv` | 3,999 synthetic patients |
| `web/conditions.json` | Names of every illness in the patient records |
| `web/trials.json` | Four real trials from ClinicalTrials.gov |
| `eval/evaluate.js` | Test against the TREC expert labels |
| `tools/` | Scripts that made the two data files |
| `tests/` | `node --test tests/test_engine.js` |

## First results

The rule checker was compared with expert labels from TREC Clinical Trials. The reader's mistakes were studied on 2021 only, so 2022 is the fairer test.

| | TREC 2021 | TREC 2022 |
|---|---|---|
| Eligible patients wrongly ruled out | 19.7% | 9.0% |
| Excluded patients correctly ruled out | 38.8% | 26.5% |

Across 24,069 trials, the reader fully understands 15.8% of the sentences and partly understands 16.8%. Another 9.8% are questions for the clinic, such as consent. It cannot read the other 57.5%. The planned free language model is meant to close that gap.

## Known limits

- The agent is a search over allowed changes, not a language model.
- Synthea patients are synthetic, so the counts are not real-world numbers. Synthea has no type 1 diabetes, ketoacidosis or pancreatitis, for example, so those rules remove nobody.
- Impossible Synthea lab values, and results older than 24 months, count as missing.
- Qualifying is not the same as agreeing to join.

## Rebuild the data

```
git clone https://github.com/synthetichealth/synthea && cd synthea
./run_synthea -s 42 -cs 42 -r 20261201 -e 20261201 -p 4000 -a 18-90 --exporter.csv.export=true --exporter.years_of_history=5 Massachusetts
cd .. && python tools/make_patients.py synthea/output/csv web/patients.csv
git clone https://github.com/ncbi-nlp/TrialGPT
python tools/make_trials.py TrialGPT web/trials.json
node eval/evaluate.js TrialGPT
```

## Sources

- Synthea: github.com/synthetichealth/synthea
- TrialGPT dataset (TREC Clinical Trials 2021 and 2022): github.com/ncbi-nlp/TrialGPT
- Base paper: TrialMatchAI, Nature Communications (2026), doi 10.1038/s41467-026-70509-w
- Relaxing eligibility rules: Liu et al., Nature 592 (2021), doi 10.1038/s41586-021-03430-5
