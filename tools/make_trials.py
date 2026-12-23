"""Copy the example trials (real ClinicalTrials.gov text) out of the TrialGPT dataset.

Usage: python tools/make_trials.py <trialgpt repo> web/trials.json
"""
import json
import re
import sys

PICKS = ["NCT01789788", "NCT00962065", "NCT02978105", "NCT01669928"]


def lines(text):
    text = re.sub(r"^\s*(key\s+)?(inclusion criteria)?\s*:\s*", "", text.strip(), flags=re.I)
    return [re.sub(r"\s+", " ", x).strip(" -") for x in text.split("\n") if x.strip(" -:\n")]


def main(repo, out):
    found = {}
    for year in ("trec_2021", "trec_2022"):
        for patient in json.load(open(f"{repo}/dataset/{year}/retrieved_trials.json")):
            for grade in "012":
                for t in patient[grade]:
                    if t["NCTID"] in PICKS:
                        found[t["NCTID"]] = {
                            "id": t["NCTID"],
                            "title": t["brief_title"],
                            "phase": t["phase"],
                            "needed": int(float(t["enrollment"])),
                            "inclusion": lines(t["inclusion_criteria"]),
                            "exclusion": lines(t["exclusion_criteria"]),
                        }
    json.dump([found[i] for i in PICKS], open(out, "w"), indent=1, ensure_ascii=False)
    print(len(found), "trials written to", out)


if __name__ == "__main__":
    main(*sys.argv[1:3])
