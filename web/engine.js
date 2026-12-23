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
  ckd: ['Chronic kidney disease', /\b(chronic (kidney|renal) (disease|failure)|ckd|renal (failure|insufficiency)|kidney failure|nephropathy)\b/i],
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

/* One sentence -> { status, rules }. status: read | part | visit | unread */
function readSentence(raw, side) {
  const full = clean(raw), exc = side === 'exc', rules = [];
  const cut = full.search(/\b(other than|except|unless|with the exception)\b/i);
  const s = cut >= 0 ? full.slice(0, cut) : full;
  let part = cut >= 0;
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
    if (rules.some(r => r.field === 'glucose' || r.field === 'a1c' || r.field === 'sbp')) { rx = []; dx = dx.filter(k => k !== 'htn' || !exc); }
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
    });
  }

  if (!rules.length) return { text: raw, side, status: visit || (exc && /\b(investigator|participat\w+ in (another|any)|investigational)\b/i.test(s)) ? 'visit' : 'unread', rules };
  // Something in the sentence is still not checked: a time limit, a severity word, or an extra item in a list.
  if (/\b\d+\s*(day|week|month|hour)s?\b|\b(for|within|last|past|prior)\b[^.]*\byears?\b|\b(severe|significant|uncontrolled|untreated|unstable|active|stable|recent|clinically|planning|gestational|caucasian|asian|black|hispanic|race|ethnicity)\b/i.test(s)) part = true;
  const items = s.split(/,|;|\bor\b/).filter(x => x.trim().length > 3);
  if (items.length > 1 && items.some(x => !/\d/.test(x) && ![...Object.values(DX), ...Object.values(RX)].some(d => d[1].test(x)) && !Object.values(FIELDS).some(f => f.words.test(x)) && !/\b(fe)?males?\b|inclusive|lactat|breast|^\W*(adults?|patients?|subjects?|participants?|adult patients)\W*$/i.test(x))) part = true;
  return { text: raw, side, status: part ? 'part' : 'read', rules };
}

function readTrial(inclusion, exclusion) {
  const sentences = [...inclusion.map(t => readSentence(t, 'inc')), ...exclusion.map(t => readSentence(t, 'exc'))];
  const rules = [];
  sentences.forEach(s => {                 // the same check written twice counts once
    s.rules.forEach(r => {
      const same = rules.find(q => q.type === r.type && (r.type === 'num' ? q.field === r.field : JSON.stringify([q.any, q.need, q.sex]) === JSON.stringify([r.any, r.need, r.sex])));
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

/* 1 = meets the rule, 0 = does not, null = the record does not say */
function check(r, p) {
  if (r.off) return 1;
  if (r.type === 'num') {
    const v = p[r.field];
    if (v == null) return null;
    return (r.min == null || v >= r.min) && (r.max == null || v <= r.max) ? 1 : 0;
  }
  if (r.type === 'sex') return p.sex == null ? null : +(p.sex === r.sex);
  const have = r.type === 'dx' ? p.dx : p.rx;
  if (r.any.some(k => have.has(k))) return r.need ? 1 : 0;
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

/* Every single change the agent is allowed to propose. cost: 1 = one small step, 3 = dropping a rule. */
function options(rules, refused) {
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
    } else if (r.type !== 'sex' && !refused[r.id + 'off']) out.push({ id: r.id, key: 'off', cost: 3, set: { off: true } });
  });
  return out;
}

/* The agent's choice: the cheapest change that reaches the target,
   otherwise the single small step that brings in most patients.
   If no single change helps, it tries two changes together. */
function suggest(rules, patients, target, refused) {
  refused = refused || {};
  const now = simulate(rules, patients);
  if (now.pass >= target) return { done: true, now };
  const one = options(rules, refused);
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

function parsePatients(csv) {
  const [head, ...rows] = csv.trim().split(/\r?\n/), cols = head.split(',');
  return rows.map(l => {
    const v = l.split(','), p = {};
    cols.forEach((c, i) => {
      if (c === 'dx' || c === 'rx') p[c] = new Set(v[i] ? v[i].split('|') : []);
      else if (c === 'sex') p.sex = v[i] || null;
      else p[c] = v[i] === '' || v[i] == null ? null : +v[i];
    });
    return p;
  });
}

function label(r) {
  if (r.type === 'num') return FIELDS[r.field].name;
  if (r.type === 'sex') return r.sex === 'F' ? 'Women only' : 'Men only';
  const names = r.any.map(k => (r.type === 'dx' ? DX : RX)[k][0]).join(' or ');
  return (r.need ? (r.type === 'dx' ? 'Has ' : 'Takes ') : (r.type === 'dx' ? 'Does not have ' : 'Does not take ')) + names.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase());
}

const API = { FIELDS, DX, RX, SANE, limits, clean, readSentence, readTrial, check, simulate, options, suggest, apply, parsePatients, label };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.Engine = API;
})(this);
