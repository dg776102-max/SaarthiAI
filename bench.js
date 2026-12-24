'use strict';
// Optional speed + correctness test (only runs when MODEL_BENCH=true). It never changes which models Saarthi uses.
const TASKS = [
  ['is_palindrome(s): True if s reads the same forwards and backwards ignoring case and non-alphanumerics', "assert is_palindrome('A man, a plan, a canal: Panama') and not is_palindrome('hello') and is_palindrome('')"],
  ['fizzbuzz(n): list of strings for 1..n using Fizz, Buzz, FizzBuzz', "assert fizzbuzz(15)[-1]=='FizzBuzz' and fizzbuzz(5)==['1','2','Fizz','4','Buzz']"],
  ['merge_intervals(iv): merge overlapping [start,end] intervals, return sorted list of lists', "assert merge_intervals([[1,3],[2,6],[8,10],[15,18]])==[[1,6],[8,10],[15,18]] and merge_intervals([[1,4],[4,5]])==[[1,5]] and merge_intervals([])==[]"],
  ['lru_cache_sim(capacity, ops): ops is a list of ("put",k,v) or ("get",k); return the list of results of get ops (-1 if missing) for an LRU cache', "assert lru_cache_sim(2,[('put',1,1),('put',2,2),('get',1),('put',3,3),('get',2),('get',3)])==[1,-1,3]"],
  ['roman_to_int(s): convert a Roman numeral string to an integer', "assert roman_to_int('MCMXCIV')==1994 and roman_to_int('IX')==9 and roman_to_int('LVIII')==58"],
  ['parse_csv_line(line): split one CSV line into fields, supporting double-quoted fields that contain commas and escaped quotes ("")', "assert parse_csv_line('a,\"b,c\",d')==['a','b,c','d'] and parse_csv_line('x,\"he said \"\"hi\"\"\"')==['x','he said \"hi\"']"],
  ['top_k_frequent(words, k): the k most frequent words, ties broken alphabetically', "assert top_k_frequent(['i','love','leetcode','i','love','coding'],2)==['i','love']"],
  ['bracket_ok(s): True if (), [], {} are balanced and properly nested', "assert bracket_ok('([]{})') and not bracket_ok('(]') and not bracket_ok('((') and bracket_ok('')"]
];
function codeOf(text) {
  text = String(text || '').replace(/<(thought|think)>[\s\S]*?<\/\1>/g, '');
  const m = /```(?:python|py)?\n([\s\S]*?)```/.exec(text);
  return (m ? m[1] : text).trim();
}
async function benchModel({ name, url, key, runner, log }) {
  let pass = 0, fail = 0, err = 0, ms = 0, n = 0;
  for (const [prompt, test] of TASKS) {
    const t0 = Date.now();
    try {
      const r = await fetch(url + '/chat/completions', { method: 'POST', signal: AbortSignal.timeout(90000), headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name, messages: [{ role: 'user', content: 'Write a Python function. ' + prompt + '. Reply with only one ```python code block, no explanation.' }], max_tokens: 1500, stream: false }) });
      if (!r.ok) { err++; log(`  ${name}: HTTP ${r.status}`); continue; }
      const j = await r.json();
      const took = Date.now() - t0; ms += took; n++;
      const code = codeOf(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content);
      const res = await runner.run({ language: 'python', code: code + '\n\n' + test + "\nprint('PASS')", timeoutSec: 15 });
      if (/PASS/.test(String(res.stdout || ''))) pass++; else fail++;
    } catch (e) { err++; log(`  ${name}: ${String(e.message).slice(0, 60)}`); }
  }
  log(`[BENCH] ${name}: passed ${pass}/${TASKS.length}, wrong ${fail}, errors/timeouts ${err}, average answer time ${n ? Math.round(ms / n) : 0} ms`);
}
module.exports = { benchModel, TASKS };
