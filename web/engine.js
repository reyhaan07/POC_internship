/* Trial Feasibility Simulator: the engine.
   1. readTrial()  turns trial sentences into rules a computer can check
   2. simulate()   checks every patient against every rule: pass, fail or unclear
   3. suggest()    the agent: finds the smallest allowed change that brings in patients
   Runs the same in the web page and in Node. No server, no paid model. */
(function (root) {
'use strict';

const FIELDS = {
  age:     { name: 'Age', unit: 'years', step: 5, low: 18, high: 85, words: /\b(ages?|aged|years? old|years? of age|years or older|y\/?o)\b/i },
  a1c:     { name: 'HbA1c', unit: '%', step: 0.5, low: 6, high: 12, words: /\b(hb ?a1c|a1c|glycated ha?emoglobin|glycosylated ha?emoglobin|ha?emoglobin a1c)\b/i },
  bmi:     { name: 'BMI', unit: 'kg/m²', step: 2, low: 18, high: 50, words: /\b(bmi|body mass index)\b/i },
  sbp:     { name: 'Systolic blood pressure', unit: 'mmHg', step: 5, low: 90, high: 180, words: /\b(systolic( blood pressure| bp)?|sbp)\b/i },
  dbp:     { name: 'Diastolic blood pressure', unit: 'mmHg', step: 5, low: 50, high: 110, words: /\b(diastolic( blood pressure| bp)?|dbp)\b/i },
  egfr:    { name: 'Kidney function (eGFR)', unit: 'mL/min', step: 5, low: 15, high: 200, locked: true, words: /\b(egfr|gfr|glomerular filtration rate|creatinine clearance)\b/i },
  hb:      { name: 'Haemoglobin', unit: 'g/dL', step: 0.5, low: 7, high: 20, locked: true, words: /\b(ha?emoglobin|hgb|hb)\b(?! ?a1c)/i },
  ldl:     { name: 'LDL cholesterol', unit: 'mg/dL', step: 10, low: 40, high: 250, words: /\bldl(-c| cholesterol)?\b/i },
  glucose: { name: 'Blood glucose', unit: 'mg/dL', step: 20, low: 60, high: 300, words: /\b(plasma glucose|blood glucose|fasting glucose|fpg|fasting blood sugar)\b/i }
};
// What each lab could plausibly be when it is written in the units above. Outside this, we do not trust the reading.
const SANE = { age: [0, 110], a1c: [4, 16], bmi: [12, 80], sbp: [60, 240], dbp: [30, 150], egfr: [5, 200], hb: [4, 22], ldl: [20, 400], glucose: [40, 500] };

const DX = {
  t1d: ['Type 1 diabetes', /\b(type[- ](1|i)( diabetes)?|t1dm?|insulin[- ]dependent diabetes)\b/i],
  t2d: ['Type 2 diabetes', /\b(type[- ](2|ii)( diabetes)?|t2dm?|non[- ]insulin[- ]dependent diabetes)\b/i],
  dka: ['Diabetic ketoacidosis', /\bketoacidosis\b/i],
  htn: ['High blood pressure', /(?<!pulmonary (arterial )?|portal |ocular |intracranial )\b(hypertension|hypertensive|high blood pressure)\b/i],
  mi: ['Heart attack', /\b(myocardial infarction|heart attack)\b/i],
  chd: ['Coronary heart disease', /\b(coronary (artery|heart) disease|isch(a)?emic heart disease|angina)\b/i],
  stroke: ['Stroke', /\b(stroke|cerebrovascular accident)\b/i],
  hf: ['Heart failure', /\b(heart failure|chf)\b/i],
  afib: ['Atrial fibrillation', /\batrial fibrillation\b/i],
  ckd: ['Chronic kidney disease', /\b(chronic (kidney|renal) (disease|failure)|(kidney|renal) disease|ckd|renal (failure|insufficiency)|kidney failure|nephropathy)\b/i],
  esrd: ['End-stage kidney disease', /\b(end[- ]stage (renal|kidney) disease|esrd|dialysis)\b/i],
  asthma: ['Asthma', /\basthma\b/i],
  copd: ['COPD', /\b(copd|chronic obstructive pulmonary disease|emphysema)\b/i],
  epilepsy: ['Epilepsy or seizures', /\b(epilepsy|seizures?)\b/i],
  dementia: ['Dementia', /\b(dementia|alzheimer'?s?)\b/i],
  osteoporosis: ['Osteoporosis', /\bosteoporosis\b/i],
  cancer: ['Cancer', /\b(cancer|malignan\w+|carcinoma)\b/i],
  apnea: ['Sleep apnoea', /\bsleep apno?ea\b/i],
  thyroid: ['Thyroid disease', /\b(thyroid diseases?|hypothyroidism|hyperthyroidism|thyroid disorders?)\b/i],
  neuropathy: ['Diabetic neuropathy', /\b(diabetic (peripheral )?neuropathy)\b/i],
  retinopathy: ['Diabetic retinopathy', /\bretinopathy\b/i],
  substance: ['Drug or alcohol abuse', /\b((drug|alcohol|substance)( or (drug|alcohol|substance))? (abuse|dependence|addiction)|alcoholism)\b/i],
  gout: ['Gout', /\bgout\b/i],
  migraine: ['Migraine', /\bmigraines?\b/i],
  depression: ['Depression', /\b(major depress\w+|depression)\b/i],
  // The third entry finds these by name in the patient records' own condition list.
  immune: ['Weak immune system', /\b(immuno-?(deficien\w+|compromis\w+|suppress(ed|ion|ive (state|condition|disease)))|immune[- ](deficien\w+|compromis\w+)|hiv|aids|asplenia)\b/i, /immunodeficiency|\bhiv\b/i],
  autoimmune: ['Autoimmune disease', /\b(auto-?immune|lupus|rheumatoid arthritis|multiple sclerosis|inflammatory bowel disease|crohn\S*)\b/i, /lupus|rheumatoid|multiple sclerosis|crohn|ulcerative colitis|autoimmune/i],
  bleeding: ['Bleeding disorder', /\b(bleeding (disorder|diathesis|tendency)|bleeding or clotting|coagulopath\w+|coagulation disorder|ha?emophilia|thrombocytopenia)s?\b/i, /hemophilia|thrombocytopenia|coagulation|bleeding disorder/i],
  liver: ['Liver disease or hepatitis', /\b((liver|hepatic) (disease|disorder|failure|impairment|insufficiency|dysfunction)|cirrhosis|hepatitis( [abc])?|hbsag|hbv|hcv)s?\b/i, /hepatitis|cirrhosis|\bliver\b|hepatic/i],
  gbs: ['Guillain-Barré syndrome', /\bguillain[- ]barr\S*/i, /guillain/i],
  pregnant: ['Pregnancy', /\b(pregnan(t|cy))\b/i]
};
const RX = {
  metformin: ['Metformin', /\bmetformin\b/i],
  insulin: ['Insulin', /\binsulin\b(?![- ](resistance|sensitivity|secret|dependent))/i],
  statin: ['Statins', /\bstatins?\b/i],
  betablocker: ['Beta blockers', /\bbeta[- ]?(adrenergic )?blockers?\b/i],
  thiazide: ['Thiazide diuretics', /\bthiazides?\b/i],
  loop: ['Loop diuretics', /\bloop diuretics?\b/i],
  anticoagulant: ['Blood thinners', /\b(anticoagulants?|warfarin)\b/i],
  steroid: ['Steroids', /\b(cortico|gluco)?(corticoid|steroid)s?\b/i],
  opioid: ['Opioid painkillers', /\b(opioids?|opiates?)\b/i]
};
// The records can never show these, so a passing patient still needs to be asked at the clinic.
const MEDICAL = /(itis|osis|a?emia|oma|pathy|plegia|trophy|uria|algia|cele|penia|disease|disorder|syndrome|failure|infection|cancer|diabetes|fracture|ulcer|bleeding|h(a)?emorrhage|injury|transplant\w*|hepatitis [abc]|hiv|aids|tuberculosis|lupus|arthritis|obesity|sepsis|cirrhosis|embolism|thrombosis|arrhythmia|schizophrenia|parkinson\S*)s?$/i;
const VISIT = /\b(consent|contracept\w*|willing|agree(s|ment)?|able to (understand|comply|read)|ability to|speaks?|insurance|understands?|comply|compliance)\b/i;

const NUM = '(\\d+(?:\\.\\d+)?)';
function clean(s) {
  return s.replace(/\bnot younger than\b/gi, 'at least').replace(/\bnot older than\b/gi, 'at most').replace(/<\s*\/?\s*=|=\s*<|≤|⩽/g, ' ≤ ').replace(/>\s*\/?\s*=|=\s*>|≥|⩾/g, ' ≥ ').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
}

/* Reads limits such as "7 to 11%", "≤ 45", "at least 18" from the text next to a lab name. */
function limits(s) {
  let m = s.match(new RegExp('(?:between |from )?(?<![\\d.])' + NUM + '\\s*(?:%|years?|yrs?|kg\\/m\\S*)?(?: of age| old)?\\s*(?:-|to|and|through)\\s*' + NUM + '(?![\\d.]*\\s*(?:mg|months?|weeks?|days?))', 'i'));
  if (m && +m[1] < +m[2]) return { min: +m[1], max: +m[2] };
  const out = {};
  const lo = new RegExp('(?:≥|>|at least|greater than(?: or equal to)?|more than|older than|over|above|minimum(?: of)?|not less than)\\s*' + NUM, 'i');
  const hi = new RegExp('(?:≤|<|at most|less than(?: or equal to)?|younger than|under|below|up to|maximum(?: of)?|not more than|no more than)\\s*' + NUM, 'i');
  if ((m = s.match(lo))) out.min = +m[1];
  if ((m = s.match(hi))) out.max = +m[1];
  if (out.min == null && (m = s.match(new RegExp(NUM + '\\s*(?:%|years?|yrs?|kg\\/m\\S*)?(?: of age| old)?\\s*(?:and|or) (?:older|over|above|higher|greater|more)', 'i')))) out.min = +m[1];
  if (out.max == null && (m = s.match(new RegExp(NUM + '\\s*(?:%|years?|yrs?|kg\\/m\\S*)?(?: of age| old)?\\s*(?:and|or) (?:younger|under|below|lower|less)', 'i')))) out.max = +m[1];
  if (out.min != null && out.max != null && out.min >= out.max) return null;
  return out.min != null || out.max != null ? out : null;
}

let seq = 0;
const rule = (o) => Object.assign({ id: 'r' + (++seq), locked: false }, o);

/* Names of illnesses that are not in the DX list, such as "prior pancreatitis" -> pancreatitis */
function terms(s, exc) {
  const out = [];
  if (/\b(family history|risk of|risk for)\b/i.test(s)) return out;
  s.replace(/\([^)]*\)/g, ' ').split(/,|;|:|\bor\b|\band\b|\/|\bwith\b(?=\s+[a-z])/i).forEach((c, i) => {
    let t = c.trim().replace(/\s+(within|in the|during|requiring|that|which|who|at|prior|before|after|for|as|on|from|due|defined|diagnosed|confirmed|by|is|are|will|must|based|according)\b.*$/i, '').replace(/[.\s]+$/, '');
    const past = exc || /\b(prior|previous|past|history)\b/i.test(t);
    const lead = /^(patients?|subjects?|participants?|adults?|people|have|has|had|having|exclude[sd]?|excluding|prior|previous|past|(personal |medical |known |any )?history of|known|any|active|current|currently|recent|severe|significant|clinically|uncontrolled|untreated|unstable|documented|confirmed|suspected|established|symptomatic|presence of|evidence of|diagnos(is|ed) (of|with)|diagnosed|suffering from|a|an|the|other|serious|major|no|without|not)\s+/i;
    while (lead.test(t)) t = t.replace(lead, '');
    const n = t.split(/\s+/).length;
    if (n > 4 || t.length < 3 || /\d{2,}|[<>≤≥%]/.test(t) || !MEDICAL.test(t)) return;
    if (/^(disease|disorder|syndrome|failure|infection|injury|illness|cancer|diabetes|bleeding|ulcer|fracture)s?$/i.test(t) || /\b(this|these|such|condition|concomitant|medical|chronic disease|study|investigat\w+)\b/i.test(t)) return;
    if ([...Object.values(DX), ...Object.values(RX)].some(d => d[1].test(t))) return;
    if (!exc && i > 0 && !/\bwith\b|\bdiagnos/i.test(s)) return;
    if (!out.some(o => o.term.toLowerCase() === t.toLowerCase())) out.push({ term: t, past });
  });
  return out;
}

/* A pasted paragraph -> { inclusion, exclusion }. "Exclude ..." and headings switch sides. */
function splitText(text) {
  const out = { inclusion: [], exclusion: [] };
  let mode = 'inclusion';
  text.replace(/^\s*\d{1,2}[.)]\s+(?=\D)/gm, '').split(/\n+|(?<=[^\d\s][.;])\s+(?=[A-Z])|(?<=[\d%][.;])\s+(?=[A-Z])/).forEach(x => {
    let s = x.trim().replace(/^[-•*\d.)\s]*(?=[A-Za-z≥≤<>])/, m => (/\d/.test(m) && !/[.)]\s*$/.test(m) ? m : '')).replace(/^["“]|["”]$/g, '');
    if (!s) return;
    const head = s.match(/^(?:key\s+)?(inclusion|exclusion)(?:\s+criteria)?\s*:?\s*$|^(?:key\s+)?(inclusion|exclusion)(?:\s+criteria)?\s*:\s*/i);
    if (head) { mode = (head[1] || head[2]).toLowerCase(); s = s.slice(head[0].length).trim(); if (!s) return; }
    const m = s.match(/^(.*?)[,;.]?\s*\b(exclude[sd]?|excluding|not eligible(?: if)?|cannot join(?: if)?)\b:?\s*(?:if |those with |patients with |anyone with )?(.*)$/i);
    if (m && m[3]) { if (/\w{3}/.test(m[1])) out[mode].push(m[1].trim()); out.exclusion.push(m[3].trim()); }
    else out[mode].push(s);
  });
  return out;
}

/* One sentence -> { status, rules }. status: read | part | visit | unread */
function readSentence(raw, side) {
  const full = clean(raw), exc = side === 'exc', rules = [];
  const cut = full.search(/\b(other than|except|unless|with the exception)\b/i);
  const s = cut >= 0 ? full.slice(0, cut) : full;
  let part = cut >= 0, timed = '';
  const visit = VISIT.test(s);

  // 1. Numbers. A sentence may mention a lab and an age, so read only the text up to the next lab name.
  const spots = [];
  for (const f in FIELDS) { const m = s.match(FIELDS[f].words); if (m) spots.push({ f, at: m.index, end: m.index + m[0].length }); }
  spots.sort((a, b) => a.at - b.at);
  const groupOnly = exc && /\b(wom[ae]n|females?|m[ae]n|males?)\b/i.test(s);
  spots.forEach((p, i) => {
    const next = spots[i + 1] ? spots[i + 1].at : s.length;
    let b = limits(s.slice(p.end, Math.min(next, p.end + (p.f === 'age' ? 40 : 90))));
    if (!b && p.f === 'age') b = limits(s.slice(i ? spots[i - 1].end : 0, p.end + 12));
    if (!b) return;
    const [lo, hi] = SANE[p.f];
    if ([b.min, b.max].some(v => v != null && (v < lo || v > hi))) { part = true; return; }
    if (groupOnly && p.f === 'age') { part = true; return; }
    if (exc) {                              // "exclude if below 30" means "must be 30 or more"
      if (b.min != null && b.max != null) { part = true; return; }
      b = b.min != null ? { max: b.min } : { min: b.max };
    }
    rules.push(rule({ side, type: 'num', field: p.f, min: b.min, max: b.max, text: raw, locked: !!FIELDS[p.f].locked }));
  });
  // "18-65 years" with no word such as "aged"
  if (!spots.some(p => p.f === 'age') && !exc) {
    const m = s.match(/(\d{1,2})\s*(?:-|to)\s*(\d{2})\s*(years?|yrs?)\b/i);
    if (m && +m[1] < +m[2]) rules.push(rule({ side, type: 'num', field: 'age', min: +m[1], max: +m[2], text: raw }));
  }
  // "Adults 18-75 with ..."
  if (!exc && !rules.some(r => r.field === 'age')) {
    const m = s.match(/\b(?:adults?|patients?|participants?|subjects?|people|m[ae]n|wom[ae]n|males?|females?)\s*,?\s*\(?(\d{1,2})\s*(?:-|to)\s*(\d{2})\b(?!\s*(?:kg|mg|%|days?|weeks?|months?))/i);
    if (m && +m[1] < +m[2]) rules.push(rule({ side, type: 'num', field: 'age', min: +m[1], max: +m[2], text: raw }));
  }
  // "BP 150/90"
  const bp = s.match(/([<>≤≥])\s*(\d{2,3})\s*\/\s*(\d{2,3})/g);
  if (bp && /\b(bp|blood pressure|hypertens)/i.test(s)) bp.forEach(x => {
    const m = x.match(/([<>≤≥])\s*(\d{2,3})\s*\/\s*(\d{2,3})/), up = '<≤'.includes(m[1]) !== exc;
    ['sbp', 'dbp'].forEach((f, i) => {
      const v = +m[2 + i], old = rules.find(r => r.field === f);
      if (old) old[up ? 'max' : 'min'] = v;
      else rules.push(rule({ side, type: 'num', field: f, [up ? 'max' : 'min']: v, text: raw }));
    });
  });

  // 2. Sex
  const fem = /\b(females?|wom[ae]n)\b/i.test(s), mal = /\b(males?|m[ae]n)\b/i.test(s);
  if (!exc && fem !== mal && !/child-?bearing|reproductive|contracept|partner|pregnan/i.test(s)) rules.push(rule({ side, type: 'sex', sex: fem ? 'F' : 'M', text: raw, locked: true }));

  // 3. Illnesses and medicines
  if (!visit && !/\b(family history|(first|second)[- ]degree relative)\b/i.test(s)) {
    const no = exc || /\b(no (known |prior |previous )?(history|evidence|diagnosis)|without|absence of|free of|must not|not (have|had|taking|using|receiving|on))\b/i.test(s);
    const plain = s.replace(/\bnon-(?!insulin)\w+/gi, ' ');      // "non-asthma" is not asthma
    let dx = Object.keys(DX).filter(k => DX[k][1].test(plain)), rx = Object.keys(RX).filter(k => RX[k][1].test(s));
    if (/\bwash-?out\b/i.test(s)) rx = [];
    if (rules.some(r => r.field === 'sbp') && exc) dx = dx.filter(k => k !== 'htn');
    if (/\b(allerg|hypersensitiv|intoleran|contraindicat|complication)/i.test(s) && (dx.length || rx.length)) { dx = []; rx = []; part = true; }
    if (!exc && dx.includes('pregnant') || /\bnon-?pregnan/i.test(s)) {   // most inclusion lines about pregnancy ask for a negative test
      dx = dx.filter(k => k !== 'pregnant');
      if (!exc && !/^\W*pregnan|\bpregnant (wom[ae]n|females?|patients?)\b/i.test(plain) || /\b(not|non-?|negative)\b[^.]*pregnan/i.test(s))
        rules.push(rule({ side, type: 'dx', any: ['pregnant'], need: false, text: raw, locked: true }));
      else dx.push('pregnant');
    }
    const put = (type, any, need) => rules.push(rule({ side, type, any, need, text: raw, locked: type === 'dx' || need }));
    [['dx', dx], ['rx', rx]].forEach(([type, ids]) => {
      if (!ids.length) return;
      if (no) ids.forEach(k => put(type, [k], false));
      else if (ids.length > 1 && !/\b(or|and\/or)\b|,|\//i.test(s)) ids.forEach(k => put(type, [k], true));
      else put(type, ids, true);
      if (type === 'rx' && !no) {          // "on stable metformin for at least 90 days"
        const after = s.slice(s.search(RX[ids[0]][1])), m = after.match(/^[^,;]*?(?:for|≥|at least|minimum of)\s*(?:at least|≥|a minimum of|more than)?\s*(\d+)\s*(day|week|month|year)s?\b/i);
        if (m) { timed = m[0]; rules.filter(r => r.type === 'rx').forEach(r => { r.days = Math.round(+m[1] * { day: 1, week: 7, month: 30, year: 365 }[m[2].toLowerCase()]); }); }
      }
    });
    // 4. Any other illness, by name
    if (!/\b(allerg|hypersensitiv|intoleran|contraindicat)/i.test(s)) terms(s, exc).forEach(t => rules.push(rule({ side, type: 'term', term: t.term, past: t.past, need: !no, text: raw, locked: true })));
  }

  if (!rules.length) return { text: raw, side, status: visit || (exc && /\b(investigator|participat\w+ in (another|any)|investigational)\b/i.test(s)) ? 'visit' : 'unread', rules };
  // Something in the sentence is still not checked: a time limit, a severity word, or an extra item in a list.
  if (/\b\d+\s*(day|week|month|hour)s?\b|\b(for|within|last|past|prior)\b[^.]*\byears?\b|\b(severe|significant|uncontrolled|untreated|unstable|active|recent|clinically|planning|gestational|caucasian|asian|black|hispanic|race|ethnicity)\b/i.test(s.replace(timed, ''))) part = true;
  const items = s.split(/,|;|\bor\b/).filter(x => x.trim().length > 3);
  if (items.length > 1 && items.some(x => !/\d/.test(x) && ![...Object.values(DX), ...Object.values(RX)].some(d => d[1].test(x)) && !terms(x, exc).length && !Object.values(FIELDS).some(f => f.words.test(x)) && !/\b(fe)?males?\b|inclusive|lactat|breast|^\W*(adults?|patients?|subjects?|participants?|adult patients|exclude\w*)\W*$/i.test(x))) part = true;
  return { text: raw, side, status: part ? 'part' : 'read', rules };
}

function readTrial(inclusion, exclusion) {
  const sentences = [...inclusion.map(t => readSentence(t, 'inc')), ...exclusion.map(t => readSentence(t, 'exc'))];
  const rules = [];
  sentences.forEach(s => {                 // the same check written twice counts once
    s.rules.forEach(r => {
      const same = rules.find(q => q.type === r.type && (r.type === 'num' ? q.field === r.field : JSON.stringify([q.any, q.need, q.sex, q.term]) === JSON.stringify([r.any, r.need, r.sex, r.term])));
      if (!same) rules.push(r);
      else if (r.type === 'num') {
        if (r.side === 'inc' && same.side === 'inc') {   // two age groups in one trial: accept both
          same.min = same.min == null || r.min == null ? undefined : Math.min(same.min, r.min);
          same.max = same.max == null || r.max == null ? undefined : Math.max(same.max, r.max);
        } else {
          if (r.min != null) same.min = same.min == null ? r.min : Math.max(same.min, r.min);
          if (r.max != null) same.max = same.max == null ? r.max : Math.min(same.max, r.max);
        }
      }
    });
  });
  return { sentences, rules };
}

/* Illnesses outside the DX list are matched by name against every condition in the patient records. */
let NAMES = [];
const found = new Map();
const words = t => t.toLowerCase().replace(/['’]s\b/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 1 && !/^(of|the|in|to|and|with)$/.test(w)).map(w => w.replace(/(?<=[a-z]{3})(?<!s|i|u)s$/, ''));
function setConditions(names) { NAMES = names; found.clear(); LISTED = {}; }
function matches(term) {
  if (!found.has(term)) {
    const need = words(term), hit = new Set();
    NAMES.forEach((n, i) => { const have = words(n); if (need.length && need.every(w => have.includes(w))) hit.add(i); });
    found.set(term, hit);
  }
  return found.get(term);
}
function hasTerm(r, p) {
  if (p.open) {
    const said = p.says ? p.says(r.term) : null;       // free-text note: true, false or null (not mentioned)
    return said == null ? null : +(said === r.need);
  }
  let has = false;
  matches(r.term).forEach(i => { if (p.cond && (p.cond.has(i) || (r.past && p.past.has(i)))) has = true; });
  return +(has === r.need);
}

/* Adds a code such as "immune" to a patient's illnesses when the condition list contains it. */
let LISTED = {};
function listed(k, p) {
  if (!LISTED[k]) LISTED[k] = new Set(NAMES.map((n, i) => (DX[k][2].test(n) ? i : -1)).filter(i => i >= 0));
  if (p.cond) for (const i of LISTED[k]) if (p.cond.has(i) || p.past.has(i)) { p.dx.add(k); return; }
}

/* 1 = meets the rule, 0 = does not, null = the record does not say */
function check(r, p) {
  if (r.off) return 1;
  if (r.type === 'num') {
    const v = p[r.field];
    if (v == null) return null;
    return (r.min == null || v >= r.min) && (r.max == null || v <= r.max) ? 1 : 0;
  }
  if (r.type === 'term') return hasTerm(r, p);
  if (r.type === 'sex') return p.sex == null ? null : +(p.sex === r.sex);
  if (r.type === 'dx') r.any.forEach(k => { if (DX[k][2] && !p.open) listed(k, p); });
  const have = r.type === 'dx' ? p.dx : p.rx;
  if (r.any.some(k => have.has(k))) {
    if (!r.need) return 0;
    if (!r.days) return 1;
    const on = Math.max(...r.any.map(k => (p.rxDays && p.rxDays[k] != null ? p.rxDays[k] : -1)));
    return on < 0 ? null : +(on >= r.days);
  }
  if (p.open) {                            // a free-text note: "not mentioned" is not the same as "no"
    const said = r.type === 'dx' ? p.notDx : p.notRx;
    if (!(said && r.any.every(k => said.has(k)))) return null;
  }
  return r.need ? 0 : 1;
}

/* Checks everyone. onlyBy[ruleId] = patients who fail that rule and no other. */
function simulate(rules, patients) {
  const state = new Uint8Array(patients.length), onlyBy = {}, missing = {};
  let pass = 0, unclear = 0;
  rules.forEach(r => { onlyBy[r.id] = 0; });
  patients.forEach((p, i) => {
    let fails = 0, last = null; const gaps = [];
    for (const r of rules) { const c = check(r, p); if (c === 0) { fails++; last = r.id; } else if (c === null) gaps.push(r); }
    if (!fails && !gaps.length) { pass++; state[i] = 2; }
    else if (!fails) { unclear++; state[i] = 1; gaps.forEach(r => { missing[r.id] = (missing[r.id] || 0) + 1; }); }
    else if (fails === 1 && !gaps.length) onlyBy[last]++;
  });
  return { state, pass, unclear, fail: patients.length - pass - unclear, onlyBy, missing };
}

const round = v => Math.round(v * 10) / 10;
const apply = (rules, changes) => rules.map(r => { const c = changes.filter(x => x.id === r.id); return c.length ? Object.assign({}, r, ...c.map(x => x.set)) : r; });

/* Every single change the agent is allowed to propose. cost: 1 = one small step, 4 = dropping a rule. */
function options(rules, refused, ref) {
  const out = [];
  rules.forEach(r => {
    if (r.locked || r.off) return;
    if (r.type === 'num') {
      const f = FIELDS[r.field];
      [['max', 1, f.high], ['min', -1, f.low]].forEach(([k, dir, end]) => {
        if (r[k] == null) return;
        for (let n = 1; n <= 3; n++) {
          const to = round(r[k] + dir * n * f.step);
          if (dir * (to - end) > 0) break;
          const no = refused[r.id + k];
          if (no != null && dir * (to - no) >= 0) break;   // said no to 75: never offer 75 or more again
          out.push({ id: r.id, key: k, from: r[k], to, cost: n, set: { [k]: to } });
        }
      });
    }
    if (r.type === 'sex' || refused[r.id + 'off']) return;
    const seen = ref ? share(ref, r) : null;       // drop a rule only when similar trials rarely use it
    if (seen != null ? seen < RARE : r.type === 'rx') out.push({ id: r.id, key: 'off', cost: 4, set: { off: true } });
  });
  return out;
}

/* The agent's choice: the cheapest change that reaches the target,
   otherwise the single small step that brings in most patients.
   If no single change helps, it tries two changes together. */
function suggest(rules, patients, target, refused, ref) {
  refused = refused || {};
  const now = simulate(rules, patients);
  // First make the trial safe, then look for more patients.
  const add = ref ? missingRules(rules, ref, refused)[0] : null;
  if (add) {
    const after = simulate(rules.concat(add.rule), patients);
    return { add, now, after, gain: after.pass - now.pass };
  }
  if (now.pass >= target) return { done: true, now };
  const one = options(rules, refused, ref);
  const score = (changes) => {
    const after = simulate(apply(rules, changes), patients);
    return { changes, after, gain: after.pass - now.pass, cost: changes.reduce((a, c) => a + c.cost, 0) };
  };
  let tried = one.map(c => score([c])).filter(x => x.gain > 0);
  if (!tried.length) {
    const small = one.filter(c => c.cost === 1 || c.key === 'off');
    small.forEach((a, i) => small.slice(i + 1).forEach(b => { if (a.id !== b.id || a.key !== b.key) tried.push(score([a, b])); }));
    tried = tried.filter(x => x.gain > 0);
  }
  if (!tried.length) return { stuck: true, now };
  const hit = tried.filter(x => x.after.pass >= target);
  const single = tried.filter(x => x.changes.every(c => c.cost === 1 || c.key === 'off'));
  if (!hit.length && single.length) tried = single;   // far from the target: still move one small step at a time
  const best = (hit.length ? hit.sort((a, b) => a.cost - b.cost || b.gain - a.gain) : tried.sort((a, b) => b.gain / b.cost - a.gain / a.cost || a.cost - b.cost))[0];
  return Object.assign({ now, tried: tried.length }, best);
}

/* ---------- Learning from similar past trials ----------
   The library has one line per trial: id, title, medicines, illnesses, rules.
   A rule is written as "-dx:pregnant" (must not), "+dx:t2d" (must), "age:18:65" (limits), "-t:gout" (by name). */
const COMMON = 0.3, RARE = 0.15, ENOUGH = 8, MOST_ADDED = 4;
function encode(r) {
  if (r.type === 'num') return `${r.field}:${r.min == null ? '' : r.min}:${r.max == null ? '' : r.max}`;
  if (r.type === 'sex') return `sex:${r.sex}`;
  if (r.type === 'term') return `${r.need ? '+' : '-'}t:${r.term.toLowerCase()}`;
  return r.any.length > 1 && r.need ? '' : r.any.map(k => `${r.need ? '+' : '-'}${r.type}:${k}`).join('|');
}
function parseLibrary(tsv) {
  return tsv.trim().split('\n').map(l => { const [id, title, drugs, ill, rules] = l.split('\t'); return { id, title, drugs, ill, rules: rules ? rules.split('|') : [], text: (title + ' ' + drugs).toLowerCase() }; });
}
const FILLER = /^(vaccines?|mrna|dna|new|novel|tablets?|capsules?|injections?|oral|mg|ml|medicine|drug|for|against|adjuvanted|inactivated|live|dose|the|a|an)$/;
const isVaccine = t => /vaccin|immuniz|immunis/i.test(t.text);
const isCovid = t => /covid|sars-cov-2|coronavirus/i.test(t.text + t.ill);

/* Finds the closest past trials. The less we know about the medicine, the wider the search. */
function similar(library, q) {
  const name = (q.name || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !FILLER.test(w));
  const ill = (q.illness || '').trim(), vaccine = q.kind === 'vaccine';
  // Trial numbers are given out in order, so this keeps only trials registered before 2020.
  const lib = q.in2019 ? library.filter(t => t.id < 'NCT04216000' && !isCovid(t)) : library;
  const code = Object.keys(DX).find(k => ill && DX[k][1].test(clean(ill))), need = words(ill);
  const sameName = t => name.length && name.every(w => t.text.includes(w));
  const sameIll = t => ill && (code ? DX[code][1].test(t.ill + ' ' + t.title) : need.every(w => words(t.ill + ' ' + t.title).includes(w)));
  const tries = vaccine
    ? [['the same vaccine', 'high', t => isVaccine(t) && sameName(t)], ['vaccines for the same illness', 'medium', t => isVaccine(t) && sameIll(t)], ['other vaccines', 'low', isVaccine]]
    : [['the same medicine for the same illness', 'high', t => sameName(t) && sameIll(t)], ['the same medicine', 'medium', sameName], ['the same illness', name.length ? 'low' : 'medium', sameIll]];
  for (const [how, sure, test] of tries) {
    const hit = lib.filter(test);
    if (hit.length >= ENOUGH) return Object.assign(count(hit), { how, sure });
  }
  return null;
}
function count(trials) {
  const seen = {}, limits = {};
  trials.forEach(t => new Set(t.rules).forEach(c => {
    const [k, a, b] = c.split(':');
    if (FIELDS[k]) { (limits[k] = limits[k] || []).push([a === '' ? null : +a, b === '' ? null : +b]); seen[k] = (seen[k] || 0) + 1; }
    else seen[c] = (seen[c] || 0) + 1;
  }));
  return { n: trials.length, seen, limits, trials };
}
/* How many of the similar trials have this rule, from 0 to 1. Rules matched only by name are not in the library. */
function share(ref, r) {
  if (r.type === 'term' || r.type === 'sex') return null;
  const keys = r.type === 'num' ? [r.field] : encode(r).split('|');
  return Math.max(...keys.map(k => (ref.seen[k] || 0) / ref.n));
}
function examples(ref, r) {
  if (r.type === 'term') return [];
  const key = r.type === 'num' ? r.field + ':' : encode(r).split('|')[0];
  return ref.trials.filter(t => t.rules.some(c => (r.type === 'num' ? c.startsWith(key) : c === key))).slice(0, 3).map(t => t.id);
}
const common = (values) => { const c = {}; let best = null; values.forEach(v => { c[v] = (c[v] || 0) + 1; if (best == null || c[v] > c[best]) best = v; }); return best; };
const fromCode = (code, extra) => {
  const [k, v] = code.slice(1).split(':'), need = code[0] === '+';
  return Object.assign({ id: 'a-' + code.slice(1).replace(/[^a-z0-9]+/gi, '-'), side: need ? 'inc' : 'exc', locked: true, need, text: '' }, k === 't' ? { type: 'term', term: v, past: true } : { type: k, any: [v] }, extra);
};

/* Safety rules that similar trials often have and this one does not */
function missingRules(rules, ref, refused) {
  const said = rules.filter(r => r.added).length + Object.keys(refused).filter(k => k.startsWith('add-')).length;
  if (said >= MOST_ADDED) return [];
  return Object.keys(ref.seen).filter(c => c.startsWith('-dx:') && ref.seen[c] / ref.n >= COMMON && !refused['add-' + c]).filter(c => {
    const k = c.slice(4);
    return !rules.some(r => r.type === 'dx' && r.any.includes(k));
  }).sort((a, b) => ref.seen[b] - ref.seen[a]).map(c => ({ code: c, share: ref.seen[c] / ref.n, n: ref.n, rule: fromCode(c, { added: true }) }));
}

/* When only trial text is given, the illness it asks for tells us which past trials to compare with. */
function guessIllness(rules) {
  const r = rules.find(x => x.need && x.type === 'dx') || rules.find(x => x.need && x.type === 'term');
  return !r ? '' : r.type === 'dx' ? DX[r.any[0]][0] : r.term;
}

/* Only a medicine or vaccine name is given: draft the whole rule list from similar trials. */
function draft(ref, q) {
  const rules = [], ill = (q.illness || '').trim();
  const put = (r) => { if (!rules.some(x => x.id === r.id)) rules.push(Object.assign(r, { share: share(ref, r), from: examples(ref, r) })); };
  Object.keys(ref.limits).filter(f => ref.limits[f].length / ref.n >= COMMON).forEach(f => {
    const all = ref.limits[f].filter(([lo]) => f !== 'age' || lo == null || lo >= 18);      // the practice patients are adults
    const lo = all.map(x => x[0]).filter(v => v != null), hi = all.map(x => x[1]).filter(v => v != null);
    const r = { id: 'a-' + f, side: 'inc', type: 'num', field: f, locked: !!FIELDS[f].locked, text: '' };
    if (lo.length * 2 > all.length) r.min = +common(lo);
    if (hi.length * 2 > all.length) r.max = +common(hi);
    if ((r.min != null || r.max != null) && !(r.min >= r.max)) put(r);
  });
  if (/obes/i.test(ill) && !rules.some(r => r.field === 'bmi')) put({ id: 'a-bmi', side: 'inc', type: 'num', field: 'bmi', min: 30, text: '' });
  else if (ill && !/obes/i.test(ill) && q.kind !== 'vaccine') {
    const k = Object.keys(DX).find(d => DX[d][1].test(clean(ill)));
    put(fromCode(k ? '+dx:' + k : '+t:' + ill.toLowerCase()));
  }
  Object.keys(ref.seen).filter(c => /^-(dx|rx):/.test(c) && ref.seen[c] / ref.n >= 0.2).sort((a, b) => ref.seen[b] - ref.seen[a]).slice(0, 8).forEach(c => {
    const r = fromCode(c);
    if (!rules.some(x => x.type === r.type && x.need && x.any && x.any.includes(r.any[0]))) put(r);
  });
  return rules;
}

/* Reads a free-text patient note into the same shape as a record.
   open: true means "not mentioned" is unclear, never "no". */
function readNote(note) {
  const s = clean(note), p = { open: true, dx: new Set(), rx: new Set(), rxDays: {}, notDx: new Set(), notRx: new Set(), age: null, sex: null };
  let m;
  if ((m = s.match(/(\d{1,3})\s*-?\s*(?:years?|yrs?|y)[\s-]*(?:olds?|\/?o\b)/i)) || (m = s.match(/\b(\d{1,3})\s*(?:yo|y\/o|[MF])\b/)) || (m = s.match(/\bage[d:]?\s*(\d{1,3})\b/i))) p.age = +m[1];
  else if (/(\d{1,2})\s*-?\s*(months?|weeks?|days?)[\s-]*old/i.test(s)) p.age = 0;
  if ((m = s.match(/\b(wom[ae]n|female|lady|girl|m[ae]n|male|gentleman|boy)\b|\b\d{1,3}\s*(?:yo\s*)?([MF])\b/i))) p.sex = /^(wom|female|lady|girl|f$)/i.test(m[1] || m[2]) ? 'F' : 'M';
  const labs = { a1c: /\b(?:hb ?a1c|a1c)\D{0,20}?(\d+(?:\.\d+)?)/i, bmi: /\b(?:bmi|body mass index)\D{0,15}?(\d+(?:\.\d+)?)/i, egfr: /\b(?:egfr|gfr)\D{0,15}?(\d+(?:\.\d+)?)/i, hb: /\b(?:ha?emoglobin|hgb|hb)\b(?! ?a1c)\D{0,12}?(\d+(?:\.\d+)?)/i };
  for (const k in labs) { m = s.match(labs[k]); const v = m ? +m[1] : null; p[k] = v != null && v >= SANE[k][0] && v <= SANE[k][1] ? v : null; }
  if ((m = s.match(/\b(?:bp|blood pressure)\D{0,20}?(\d{2,3})\s*\/\s*(\d{2,3})/i))) { p.sbp = +m[1]; p.dbp = +m[2]; }
  const NOT = /\b(no|not|denies|denied|without|negative for|never)\b[^.;]*$/i;
  s.split(/(?<=[.;])\s+/).forEach(line => {
    if (/\b(mother|father|brother|sister|family history|parents?)\b/i.test(line)) return;
    [['dx', 'notDx', DX], ['rx', 'notRx', RX]].forEach(([yes, no, list]) => {
      for (const k in list) {
        const hit = line.match(list[k][1]);
        if (!hit) continue;
        const before = line.slice(Math.max(0, hit.index - 60), hit.index), negated = NOT.test(before) && !/\bbut\b/i.test(before);
        p[negated ? no : yes].add(k);
        const time = yes === 'rx' && !negated && line.slice(hit.index).match(/^[^,;.]*?\b(?:for|since)\s+(?:the (?:last|past) )?(\d+)\s*(day|week|month|year)s?\b/i);
        if (time) p.rxDays[k] = +time[1] * { day: 1, week: 7, month: 30, year: 365 }[time[2].toLowerCase()];
      }
    });
  });
  p.says = term => {
    const at = s.toLowerCase().indexOf(term.toLowerCase());
    return at < 0 ? null : !NOT.test(s.slice(Math.max(0, at - 60), at));
  };
  if (p.sex === 'M') p.notDx.add('pregnant');
  if (p.dx.has('t2d') && !p.dx.has('t1d')) p.notDx.add('t1d');
  return p;
}
/* 'yes' | 'no' | 'ask' for one patient */
function verdict(rules, p) {
  const c = rules.map(r => check(r, p));
  return c.includes(0) ? 'no' : c.includes(null) ? 'ask' : 'yes';
}

function parsePatients(csv) {
  const [head, ...rows] = csv.trim().split(/\r?\n/), cols = head.split(',');
  return rows.map(l => {
    const v = l.split(','), p = {};
    cols.forEach((c, i) => {
      const list = v[i] ? v[i].split('|') : [];
      if (c === 'dx') p.dx = new Set(list);
      else if (c === 'rx') { p.rxDays = {}; list.forEach(x => { const [k, d] = x.split(':'); p.rxDays[k] = +d; }); p.rx = new Set(Object.keys(p.rxDays)); }
      else if (c === 'cond') { p.cond = new Set(list.filter(x => !x.endsWith('p')).map(Number)); p.past = new Set(list.filter(x => x.endsWith('p')).map(x => parseInt(x))); }
      else if (c === 'sex') p.sex = v[i] || null;
      else p[c] = v[i] === '' || v[i] == null ? null : +v[i];
    });
    return p;
  });
}

function label(r) {
  if (r.type === 'num') return FIELDS[r.field].name;
  if (r.type === 'term') return (r.need ? 'Has ' : (r.past ? 'Never had ' : 'Does not have ')) + r.term;
  if (r.type === 'sex') return r.sex === 'F' ? 'Women only' : 'Men only';
  if (r.type === 'dx' && r.any.join() === 'pregnant') return r.need ? 'Is pregnant' : 'Is not pregnant';
  const names = r.any.map(k => (r.type === 'dx' ? DX : RX)[k][0]).join(' or ');
  return (r.need ? (r.type === 'dx' ? 'Has ' : 'Takes ') : (r.type === 'dx' ? 'Does not have ' : 'Does not take ')) + names.replace(/^(?!Guillain)[A-Z](?=[a-z])/, c => c.toLowerCase()) + (r.days ? ` for ${r.days} days or more` : '');
}

/* What the record says for this rule, for the person-by-person view */
function value(r, p) {
  if (r.type === 'num') return p[r.field] == null ? 'no recent result' : `${p[r.field]} ${FIELDS[r.field].unit}`;
  if (r.type === 'sex') return p.sex == null ? 'not mentioned' : p.sex === 'F' ? 'woman' : 'man';
  if (p.open) {
    if (r.type === 'term') { const x = p.says(r.term); return x == null ? 'not mentioned' : x ? 'mentioned' : 'the note says no'; }
    const [yes, no] = r.type === 'dx' ? [p.dx, p.notDx] : [p.rx, p.notRx], k = r.any.find(x => yes.has(x));
    return k ? (r.type === 'rx' ? (p.rxDays[k] != null ? `taking it for ${p.rxDays[k]} days` : 'taking it, but not for how long') : 'mentioned') : r.any.some(x => no.has(x)) ? 'the note says no' : 'not mentioned';
  }
  if (r.type === 'term') { const n = [...matches(r.term)].filter(i => p.cond.has(i) || p.past.has(i)).map(i => NAMES[i]); return n.length ? n.join(', ') : 'not in the record'; }
  const have = r.any.filter(k => (r.type === 'dx' ? p.dx : p.rx).has(k));
  return have.length ? (r.type === 'rx' ? have.map(k => `taking it for ${p.rxDays[k]} days`).join(', ') : 'in the record') : 'not in the record';
}

const API = { FIELDS, DX, RX, SANE, limits, clean, readSentence, readTrial, splitText, setConditions, matches, value, encode, parseLibrary, similar, count, share, examples, missingRules, guessIllness, draft, readNote, verdict, isCovid, isVaccine, check, simulate, options, suggest, apply, parsePatients, label };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.Engine = API;
})(this);
