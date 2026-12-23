/* Run: node --test tests/test_engine.js */
'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const E = require('../web/engine.js'), { readNote } = require('../eval/notes.js');
const one = (t, side = 'inc') => { const [r] = E.readSentence(t, side).rules; return r && [r.field || r.type, r.min, r.max]; };
const web = f => fs.readFileSync(path.join(__dirname, '../web', f), 'utf8');
const patients = E.parsePatients(web('patients.csv')), trials = JSON.parse(web('trials.json'));

test('reads number limits', () => {
  assert.deepEqual(one('Aged 18-65 years'), ['age', 18, 65]);
  assert.deepEqual(one('18 years of age or older'), ['age', 18, undefined]);
  assert.deepEqual(one('HbA1c >/= 6.5% and </= 10.5%'), ['a1c', 6.5, 10.5]);
  assert.deepEqual(one('HbA1c 7.5% or higher'), ['a1c', 7.5, undefined]);
  assert.deepEqual(one('Body mass index < 42 kg/m^2'), ['bmi', undefined, 42]);
});
test("reads the teacher's example paragraph into six rules", () => {
  const x = E.splitText('"Adults 18–75 with type 2 diabetes, on stable metformin for at least 90 days, HbA1c 7.5–10.5%. Exclude eGFR below 45 or prior pancreatitis."');
  const { rules, sentences } = E.readTrial(x.inclusion, x.exclusion), get = f => rules.find(f);
  assert.equal(rules.length, 6);
  assert.ok(sentences.every(s => s.status === 'read'));
  const age = get(r => r.field === 'age'), a1c = get(r => r.field === 'a1c');
  assert.deepEqual([age.min, age.max, a1c.min, a1c.max, get(r => r.field === 'egfr').min], [18, 75, 7.5, 10.5, 45]);
  assert.equal(get(r => r.type === 'rx').days, 90);
  const pan = get(r => r.type === 'term');
  assert.deepEqual([pan.term, pan.need, pan.past], ['pancreatitis', false, true]);
  E.setConditions(['Acute pancreatitis']);
  const ok = { age: 50, sex: 'M', a1c: 8, egfr: 80, dx: new Set(['t2d']), rx: new Set(['metformin']), rxDays: { metformin: 120 }, cond: new Set(), past: new Set() };
  assert.equal(E.simulate(rules, [ok]).pass, 1);
  assert.equal(E.simulate(rules, [{ ...ok, rxDays: { metformin: 30 } }]).fail, 1);
  assert.equal(E.simulate(rules, [{ ...ok, past: new Set([0]) }]).fail, 1);
  assert.equal(E.simulate(rules, [{ ...ok, egfr: null }]).unclear, 1);
});
test('splits numbered lists and headings', () => {
  const x = E.splitText('Inclusion criteria:\n1. Age ≥ 40 years\n2. COPD\nExclusion criteria:\n- Asthma');
  assert.deepEqual(x, { inclusion: ['Age ≥ 40 years', 'COPD'], exclusion: ['Asthma'] });
});
test('an exclusion limit is turned round', () => {
  assert.deepEqual(one('eGFR < 30 ml/min', 'exc'), ['egfr', 30, undefined]);
});
test('pregnancy tests and "non-pregnant" exclude pregnancy', () => {
  for (const t of ['Non-pregnant females', 'Negative serum pregnancy test at screening']) {
    const r = E.readSentence(t, 'inc').rules.find(x => x.type === 'dx');
    assert.equal(r.need, false, t);
  }
});
test('"other than" is not read as an exclusion of that medicine', () => {
  assert.equal(E.readSentence('Use of any blood glucose lowering agent other than metformin', 'exc').rules.length, 0);
});
test('missing data is unclear, not a fail', () => {
  const r = E.readSentence('HbA1c 7 to 10%', 'inc').rules[0];
  assert.equal(E.check(r, { a1c: null }), null);
  assert.equal(E.check(r, { a1c: 6.9 }), 0);
  assert.equal(E.check(r, { a1c: 7 }), 1);
});
test('counts always add up', () => {
  for (const t of trials) {
    const s = E.simulate(E.readTrial(t.inclusion, t.exclusion).rules, patients);
    assert.equal(s.pass + s.unclear + s.fail, patients.length);
  }
});
test('the agent never touches locked rules, never repeats a refusal, and always finishes', () => {
  for (const t of trials) for (const answer of [() => true, () => false, i => i % 2 === 0]) {
    let rules = E.readTrial(t.inclusion, t.exclusion).rules, i = 0;
    const refused = {}, locked = JSON.stringify(rules.filter(r => r.locked));
    for (; i < 300; i++) {
      const s = E.suggest(rules, patients, 3000, refused);
      if (s.done || s.stuck) break;
      assert.ok(s.gain > 0);
      s.changes.forEach(c => { if (refused[c.id + c.key] != null && c.key !== 'off') assert.ok(c.key === 'max' ? c.to < refused[c.id + c.key] : c.to > refused[c.id + c.key]); });
      if (answer(i)) {
        rules = E.apply(rules, s.changes);
        assert.equal(E.simulate(rules, patients).pass, s.after.pass);
      } else s.changes.forEach(c => { refused[c.id + c.key] = c.key === 'off' ? true : c.to; });
    }
    assert.ok(i < 300, 'loop did not end');
    assert.equal(JSON.stringify(rules.filter(r => r.locked)), locked);
  }
});
test('reads a patient note', () => {
  const p = readNote('A 58-year-old man with type 2 diabetes. HbA1c 8.4%. BP 150/90. Denies chest pain, no asthma.');
  assert.equal(p.age, 58); assert.equal(p.sex, 'M'); assert.equal(p.a1c, 8.4); assert.equal(p.sbp, 150);
  assert.ok(p.dx.has('t2d')); assert.ok(p.notDx.has('asthma'));
});
