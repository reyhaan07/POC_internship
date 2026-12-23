"""Turn Synthea CSV output into the small table the simulator uses.

Usage: python tools/make_patients.py <synthea>/output/csv web/patients.csv
Lab values older than 24 months are left empty, so the simulator reports them as unclear.
"""
import json
import os
import re
import sys

import pandas as pd

TODAY = pd.Timestamp("2026-12-01", tz="UTC")
LAB_MAX_AGE = pd.Timedelta(days=730)

LABS = {
    "a1c": "Hemoglobin A1c/Hemoglobin.total in Blood",
    "bmi": "Body mass index (BMI) [Ratio]",
    "sbp": "Systolic Blood Pressure",
    "dbp": "Diastolic Blood Pressure",
    "egfr": "Glomerular filtration rate",
    "hb": "Hemoglobin [Mass/volume] in Blood",
    "ldl": "Cholesterol in LDL",
    "glucose": "Glucose [Mass/volume] in",
}
CONDITIONS = {
    "t2d": r"^Diabetes mellitus type 2",
    "htn": r"^Essential hypertension",
    "chd": r"^Ischemic heart disease|myocardial infarction",
    "mi": r"myocardial infarction",
    "stroke": r"^Cerebrovascular accident|stroke",
    "hf": r"heart failure",
    "afib": r"^Atrial fibrillation",
    "ckd": r"^Chronic kidney disease stage [345]|^End-stage renal",
    "esrd": r"^End-stage renal",
    "asthma": r"asthma",
    "copd": r"^Pulmonary emphysema|^Chronic obstructive",
    "epilepsy": r"^Epilepsy|^Seizure disorder",
    "dementia": r"Alzheimer|dementia",
    "osteoporosis": r"^Osteoporosis",
    "cancer": r"^Malignant|carcinoma|^Neoplasm of prostate|cancer",
    "apnea": r"sleep apnea",
    "thyroid": r"thyroid",
    "neuropathy": r"^Neuropathy due to type 2",
    "retinopathy": r"retinopathy",
    "lipids": r"^Hyperlipidemia|^Hypertriglyceridemia|hypercholesterolemia",
    "substance": r"drug abuse|Opioid abuse|alcoholism|alcohol dependence",
    "gout": r"^Gout",
    "migraine": r"migraine",
    "pregnant": r"^Normal pregnancy|^Pregnant",
    "depression": r"depressive|^Depress",
}
MEDICINES = {
    "metformin": r"metformin",
    "insulin": r"insulin",
    "statin": r"statin\b",
    "betablocker": r"metoprolol|carvedilol|atenolol|propranolol",
    "thiazide": r"hydrochlorothiazide",
    "loop": r"furosemide",
    "anticoagulant": r"warfarin|rivaroxaban|apixaban|dabigatran",
    "steroid": r"prednisone|dexamethasone|methylprednisolone",
    "opioid": r"hydrocodone|oxycodone|fentanyl|tramadol|codeine|morphine|methadone",
}


# Synthea sometimes produces impossible values. Below these floors a value counts as missing.
FLOOR = {"a1c": 3.5, "glucose": 40, "ldl": 10, "hb": 4, "sbp": 70, "dbp": 40}


def tag(frame, patterns):
    """patient id -> 'a|b' for every pattern that matches one of the patient's active rows"""
    found = {}
    for name, pattern in patterns.items():
        hit = frame[frame.DESCRIPTION.str.contains(pattern, flags=re.I, regex=True)]
        for patient in hit.PATIENT.unique():
            found.setdefault(patient, []).append(name)
    return {k: "|".join(v) for k, v in found.items()}


def days_on(meds, patterns):
    """patient id -> 'metformin:1200|statin:90': days since the current unbroken course began"""
    found = {}
    for name, pattern in patterns.items():
        hit = meds[meds.DESCRIPTION.str.contains(pattern, flags=re.I, regex=True)].sort_values("START")
        for patient, rows in hit.groupby("PATIENT"):
            began = until = None
            for start, stop in zip(rows.START, rows.STOP.fillna(TODAY)):
                if until is None or (start - until).days > 30:
                    began = start
                until = stop if until is None or began == start else max(until, stop)
            if rows.STOP.isna().any():
                found.setdefault(patient, []).append(f"{name}:{max(0, (TODAY - began).days)}")
    return {k: "|".join(v) for k, v in found.items()}


def all_conditions(cond, out):
    """Every illness by name, so a rule can be made for conditions outside the CONDITIONS list."""
    rows = cond[cond.DESCRIPTION.str.contains(r"\(disorder\)|^[^()]*$", regex=True)].copy()
    rows["name"] = rows.DESCRIPTION.str.replace(r"\s*\(disorder\)", "", regex=True).str.replace(r"\s+", " ", regex=True)
    names = sorted(rows.name.unique())
    number = {n: i for i, n in enumerate(names)}
    rows["no"] = rows.name.map(number)
    rows["open"] = rows.STOP.isna()
    code = {}
    for (patient, no), is_open in rows.groupby(["PATIENT", "no"]).open.any().items():
        code.setdefault(patient, []).append(str(no) if is_open else f"{no}p")   # p = in the past
    with open(out, "w") as f:
        json.dump(names, f, indent=0)
    return {k: "|".join(v) for k, v in code.items()}


def main(src, out):
    people = pd.read_csv(f"{src}/patients.csv", usecols=["Id", "BIRTHDATE", "DEATHDATE", "GENDER"])
    people = people[people.DEATHDATE.isna()].copy()
    born = pd.to_datetime(people.BIRTHDATE, utc=True)
    people["age"] = ((TODAY - born).dt.days / 365.25).astype(int)
    people = people[people.age >= 18]

    # Problems that are never "over" for a trial screen (a past heart attack still counts).
    cond = pd.read_csv(f"{src}/conditions.csv", usecols=["STOP", "PATIENT", "DESCRIPTION"])
    past = cond.DESCRIPTION.str.contains("infarction|stroke|Cerebrovascular|cancer|Malignant|carcinoma", case=False)
    dx = tag(cond[cond.STOP.isna() | past], CONDITIONS)
    meds = pd.read_csv(f"{src}/medications.csv", usecols=["START", "STOP", "PATIENT", "DESCRIPTION"])
    meds["START"] = pd.to_datetime(meds.START, utc=True)
    meds["STOP"] = pd.to_datetime(meds.STOP, utc=True)
    rx = days_on(meds, MEDICINES)
    cond = cond[cond.PATIENT.isin(people.Id)]
    every = all_conditions(cond, os.path.join(os.path.dirname(out), "conditions.json"))

    obs = pd.read_csv(f"{src}/observations.csv", usecols=["DATE", "PATIENT", "DESCRIPTION", "VALUE"])
    keep = obs.DESCRIPTION.apply(lambda d: next((k for k, v in LABS.items() if str(d).startswith(v)), None))
    obs = obs.assign(lab=keep).dropna(subset=["lab"])
    obs["DATE"] = pd.to_datetime(obs.DATE, utc=True)
    obs = obs[(TODAY - obs.DATE) <= LAB_MAX_AGE].sort_values("DATE")
    last = obs.groupby(["PATIENT", "lab"]).VALUE.last().unstack()

    rows = people.set_index("Id")[["age", "GENDER"]].rename(columns={"GENDER": "sex"})
    for lab in LABS:
        rows[lab] = pd.to_numeric(last[lab], errors="coerce").round(1).reindex(rows.index)
        if lab in FLOOR:
            rows.loc[rows[lab] < FLOOR[lab], lab] = None
    rows["dx"] = pd.Series(dx).reindex(rows.index).fillna("")
    rows["rx"] = pd.Series(rx).reindex(rows.index).fillna("")
    rows["cond"] = pd.Series(every).reindex(rows.index).fillna("")
    rows = rows.reset_index(drop=True)
    rows.insert(0, "id", range(1, len(rows) + 1))
    rows.to_csv(out, index=False)
    print(len(rows), "patients written to", out)


if __name__ == "__main__":
    main(*sys.argv[1:3])
