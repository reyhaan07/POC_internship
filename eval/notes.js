/* Reads a free-text patient note into the same shape as a structured record.
   open: true means "not mentioned" is treated as unclear, never as "no". */
'use strict';
const E = require('../web/engine.js');

function readNote(note) {
  const s = E.clean(note), p = { open: true, dx: new Set(), rx: new Set(), notDx: new Set(), notRx: new Set(), age: null, sex: null };
  let m;
  if ((m = s.match(/(\d{1,3})\s*-?\s*(?:years?|yrs?|y)[\s-]*(?:olds?|\/?o\b)/i)) || (m = s.match(/\b(\d{1,3})\s*(?:yo|y\/o|[MF])\b/)) || (m = s.match(/\bage[d:]?\s*(\d{1,3})\b/i))) p.age = +m[1];
  else if (/(\d{1,2})\s*-?\s*(months?|weeks?|days?)[\s-]*old/i.test(s)) p.age = 0;
  if ((m = s.match(/\b(wom[ae]n|female|lady|girl|m[ae]n|male|gentleman|boy)\b|\b\d{1,3}\s*(?:yo\s*)?([MF])\b/i))) p.sex = /^(wom|female|lady|girl|f$)/i.test(m[1] || m[2]) ? 'F' : 'M';

  const labs = { a1c: /\b(?:hb ?a1c|a1c)\D{0,20}?(\d+(?:\.\d+)?)/i, bmi: /\b(?:bmi|body mass index)\D{0,15}?(\d+(?:\.\d+)?)/i, egfr: /\b(?:egfr|gfr)\D{0,15}?(\d+(?:\.\d+)?)/i, hb: /\b(?:hemoglobin|hgb|hb)\b(?! ?a1c)\D{0,12}?(\d+(?:\.\d+)?)/i };
  for (const k in labs) { m = s.match(labs[k]); const v = m ? +m[1] : null; p[k] = v != null && v >= E.SANE[k][0] && v <= E.SANE[k][1] ? v : null; }
  if ((m = s.match(/\b(?:bp|blood pressure)\D{0,20}?(\d{2,3})\s*\/\s*(\d{2,3})/i))) { p.sbp = +m[1]; p.dbp = +m[2]; }

  s.split(/(?<=[.;])\s+/).forEach(line => {
    if (/\b(mother|father|brother|sister|family history|parents?)\b/i.test(line)) return;
    [['dx', 'notDx', E.DX], ['rx', 'notRx', E.RX]].forEach(([yes, no, list]) => {
      for (const k in list) {
        const hit = line.match(list[k][1]);
        if (!hit) continue;
        const before = line.slice(Math.max(0, hit.index - 60), hit.index);
        const negated = /\b(no|not|denies|denied|without|negative for|never)\b[^.;]*$/i.test(before) && !/\bbut\b/i.test(before);
        p[negated ? no : yes].add(k);
      }
    });
  });
  p.says = term => {
    const at = s.toLowerCase().indexOf(term.toLowerCase());
    if (at < 0) return null;
    return !/\b(no|not|denies|denied|without|negative for|never)\b[^.;]*$/i.test(s.slice(Math.max(0, at - 60), at));
  };
  if (p.sex === 'M') p.notDx.add('pregnant');
  return p;
}
module.exports = { readNote };
