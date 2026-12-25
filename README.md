# Trial Feasibility Simulator

**Problem statement 4: Patient–Trial Matching for Feasibility.** Screening eligibility criteria against patient data to estimate clinical trial cohort feasibility.

In one question: can this trial find enough patients?

## How it works

**Main project**

1. **Get the rules.** There are two ways, and they can be used together.
   - Trial text is given: each sentence becomes a rule a computer can check.
   - Only a medicine or vaccine name is given: the tool finds similar past trials and drafts the rules they use most. Each rule shows how many of those trials have it.
2. **Check every patient.** Each one is marked "Approved for trial", "Needs more information" or "Not approved", with the reason. Missing data is never guessed. You can also type the details of one patient.
3. **Count.** The tool shows how many patients qualify, and how many each rule costs.

"Approved" means the person fits the rules. A doctor makes the final decision.

**Proposed improvement: the agent**

This part is a proposal with an early draft. It is off by default; the switch is at the bottom of the page.

The agent looks at the simulation result and suggests one step, and you say yes or no. Then the simulation runs again.

- **Add** a safety rule that at least 30% of similar past trials have and this trial does not.
- **Change** a limit that costs too many patients.
- **Remove** a rule that fewer than 15% of similar past trials have.

It ends when there are enough patients, when no allowed step helps, or when you press Stop. You can also add your own rule in a sentence, or undo a change.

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
| `web/library.tsv` | Rules of 23,177 past trials, used for drafting and by the agent |
| `web/trials.json` | Four real trials from ClinicalTrials.gov |
| `eval/evaluate.js` | Test against the TREC expert labels |
| `eval/covid.js` | Test on an illness the tool has never seen |
| `tools/` | Scripts that made the data files |
| `tests/` | `node --test tests/test_engine.js` |

## First results

The rule checker was compared with expert labels from TREC Clinical Trials. The reader's mistakes were studied on 2021 only, so 2022 is the fairer test.

| | TREC 2021 | TREC 2022 |
|---|---|---|
| Eligible patients wrongly ruled out | 22.3% | 10.1% |
| Excluded patients correctly ruled out | 43.2% | 30.8% |

Across 24,069 trials, the reader fully understands 16.9% of the sentences and partly understands 17.4%. Another 9.8% are questions for the clinic, such as consent. It cannot read the other 55.9%. The planned free language model is meant to close that gap.

### A new illness: COVID-19, as if in 2019

`node eval/covid.js` hides every COVID-19 trial and every trial registered from 2020 on, then drafts rules for a COVID-19 vaccine from 315 other vaccine trials. The result is compared with five real COVID-19 vaccine trials (Pfizer, Moderna, J&J, Novavax, AstraZeneca), whose rules were read by hand.

- 6 of the 7 drafted safety rules are in at least one real trial: pregnancy, weak immune system, steroids, autoimmune disease, cancer and liver disease. Drug or alcohol abuse is in none.
- Of 10 safety rules that two or more real trials share, it drafted 4. It missed earlier COVID-19 infection, earlier coronavirus vaccine, vaccine allergy, bleeding disorders, recent blood products and other recent vaccines.
- It drafted a maximum age of 45, which is too strict. The real trials also took older adults.

So the draft is a starting point for a doctor, not a finished rule list. The page marks it "Not sure".

## Known limits

- Drafting counts what similar trials did. It does not understand why a rule exists, and it does not use the chemical formula.
- The past trials are the ones in the TREC data, not all of ClinicalTrials.gov.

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
node tools/make_library.js TrialGPT web/library.tsv
node eval/evaluate.js TrialGPT
```

## Sources

- Synthea: github.com/synthetichealth/synthea
- TrialGPT dataset (TREC Clinical Trials 2021 and 2022): github.com/ncbi-nlp/TrialGPT
- Base paper: TrialMatchAI, Nature Communications (2026), doi 10.1038/s41467-026-70509-w
- Relaxing eligibility rules: Liu et al., Nature 592 (2021), doi 10.1038/s41586-021-03430-5
