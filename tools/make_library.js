/* Builds the library of past trials that the simulator learns from.
   Usage: node tools/make_library.js <trialgpt repo> web/library.tsv */
'use strict';
const fs = require('fs'), path = require('path'), E = require('../web/engine.js');
const [repo, out] = process.argv.slice(2), seen = new Map();
const lines = t => t.replace(/^\s*(key\s+)?(inclusion criteria)?\s*:\s*/i, '').split('\n').map(x => x.trim()).filter(x => x.length > 3);
const flat = (t, n) => String(t).replace(/^\[|\]$|['"]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
// The example trials are left out, so the agent cannot copy a trial's own rules back to it.
const skip = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, '../web/trials.json'))).map(t => t.id));
for (const set of ['sigir', 'trec_2021', 'trec_2022'])
  for (const p of JSON.parse(fs.readFileSync(path.join(repo, 'dataset', set, 'retrieved_trials.json'))))
    for (const g of '012') for (const t of p[g]) if (!skip.has(t.NCTID)) seen.set(t.NCTID, t);
const rows = [];
for (const t of seen.values()) {
  const { rules } = E.readTrial(lines(t.inclusion_criteria), lines(t.exclusion_criteria));
  const codes = [...new Set(rules.map(E.encode).join('|').split('|').filter(c => c && !/^[+-]t:/.test(c)))];
  if (codes.length) rows.push([t.NCTID, flat(t.brief_title, 110), flat(t.drugs, 90), flat(t.diseases, 90), codes.join('|')].join('\t'));
}
fs.writeFileSync(out, rows.join('\n') + '\n');
console.log(rows.length, 'trials,', (fs.statSync(out).size / 1e6).toFixed(1), 'MB');
