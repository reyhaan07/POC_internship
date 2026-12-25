/* Unseen-illness test: draft rules for a COVID-19 vaccine using only trials registered before 2020,
   then compare with the real rules of five COVID-19 vaccine trials.
   The real rules below were read by hand from eval/covid_trials.json (registry text). Usage: node eval/covid.js */
'use strict';
const fs = require('fs'), path = require('path'), E = require('../web/engine.js');
const file = f => fs.readFileSync(path.join(__dirname, '../web', f), 'utf8');
const REAL = {                       // safety rule: trials that have it
  'dx:pregnant': ['Pfizer', 'Moderna', 'J&J', 'Novavax'],
  'dx:immune': ['Pfizer', 'Moderna', 'Novavax', 'AstraZeneca'],
  'rx:steroid': ['Pfizer', 'Moderna', 'Novavax'],
  'dx:autoimmune': ['Pfizer', 'Novavax'],             // Pfizer: phase 1 only
  'dx:cancer': ['Novavax'],                           // only while on chemotherapy
  'dx:liver': ['Pfizer'],                             // hepatitis B and C, phases 1 and 2 only
  'earlier coronavirus vaccine': ['Pfizer', 'Moderna', 'J&J', 'AstraZeneca'],
  'earlier COVID-19 infection': ['Pfizer', 'Moderna', 'Novavax'],
  'allergy to the vaccine': ['Pfizer', 'Moderna', 'Novavax'],
  'recent blood products or antibodies': ['Pfizer', 'Moderna', 'J&J', 'Novavax'],
  'another vaccine recently': ['Moderna', 'J&J', 'Novavax'],
  'dx:bleeding': ['Pfizer', 'Moderna'],
};
const q = { name: 'COVID-19 vaccine', illness: 'COVID-19', kind: 'vaccine', in2019: true };
const ref = E.similar(E.parseLibrary(file('library.tsv')), q), rules = E.draft(ref, q);
console.log(`Drafted from ${ref.n} trials (${ref.how}, confidence ${ref.sure})\n`);
const drafted = new Set();
rules.forEach(r => {
  const k = r.type === 'num' ? null : `${r.type}:${r.any[0]}`;
  if (k) drafted.add(k);
  console.log(E.label(r), r.type === 'num' ? `${r.min} to ${r.max}` : `| real trials: ${(REAL[k] || []).join(', ') || 'none'}`);
});
const often = Object.keys(REAL).filter(k => REAL[k].length >= 2), got = often.filter(k => drafted.has(k));
console.log(`\nDrafted safety rules seen in a real trial: ${[...drafted].filter(k => REAL[k]).length} of ${drafted.size}`);
console.log(`Rules in 2 or more real trials that were drafted: ${got.length} of ${often.length}`);
console.log('Missed:', often.filter(k => !drafted.has(k)).join('; '));
