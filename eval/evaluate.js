/* Compares the rule checker with the TREC Clinical Trials expert labels.
   Usage: node eval/evaluate.js <trialgpt repo>
   2 = the experts say eligible, 1 = right illness but excluded, 0 = not relevant. */
'use strict';
const fs = require('fs'), path = require('path');
const E = require('../web/engine.js'), { readNote } = require('./notes.js');
const repo = process.argv[2], show = process.argv[3];
const lines = t => t.replace(/^\s*(key\s+)?(inclusion criteria)?\s*:\s*/i, '').split('\n').map(x => x.trim()).filter(x => x.length > 3);
const cache = new Map(), kinds = { read: 0, part: 0, visit: 0, unread: 0 };
function rulesFor(t) {
  if (!cache.has(t.NCTID)) {
    const r = E.readTrial(lines(t.inclusion_criteria), lines(t.exclusion_criteria));
    r.sentences.forEach(s => kinds[s.status]++);
    cache.set(t.NCTID, r.rules);
  }
  return cache.get(t.NCTID);
}
const out = {};
for (const set of ['trec_2021', 'trec_2022']) {
  const tests = {
    'Age and sex only': r => r.type === 'sex' || r.field === 'age',
    'All rules': () => true
  };
  const n = [0, 0, 0], ruled = {}, why = {};
  for (const k in tests) ruled[k] = [0, 0, 0];
  for (const q of JSON.parse(fs.readFileSync(path.join(repo, 'dataset', set, 'retrieved_trials.json')))) {
    const p = readNote(q.patient);
    for (const g of [0, 1, 2]) for (const t of q[g]) {
      n[g]++;
      const rules = rulesFor(t);
      for (const k in tests) {
        const bad = rules.filter(tests[k]).find(r => E.check(r, p) === 0);
        if (bad) {
          ruled[k][g]++;
          if (k === 'All rules' && g === 2) { const w = E.label(bad); why[w] = (why[w] || 0) + 1; if (show === set && Math.random() < 0.02) console.log(w, bad.min, bad.max, p.age, p.sex, '|', bad.text.slice(0, 160)); }
        }
      }
    }
  }
  out[set] = { pairs: { eligible: n[2], excluded: n[1], irrelevant: n[0] } };
  for (const k in tests) out[set][k] = {
    'eligible patients wrongly ruled out %': +(100 * ruled[k][2] / n[2]).toFixed(1),
    'excluded patients correctly ruled out %': +(100 * ruled[k][1] / n[1]).toFixed(1)
  };
  if (show) console.log(set, Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 8));
}
const total = Object.values(kinds).reduce((a, b) => a + b);
out.sentences = { trials: cache.size, total };
for (const k in kinds) out.sentences[k + ' %'] = +(100 * kinds[k] / total).toFixed(1);
console.log(JSON.stringify(out, null, 1));
fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(out, null, 1) + '\n');
