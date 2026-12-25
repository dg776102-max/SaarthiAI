'use strict';
// Optional speed + correctness test (only runs when MODEL_BENCH=true). It never changes which models Saarthi uses.
const TASKS = [
[
"is_palindrome(s): True if s reads the same forwards and backwards ignoring case and non-alphanumerics",
"assert is_palindrome('A man, a plan, a canal: Panama') and not is_palindrome('hello') and is_palindrome('')"
],
[
"merge_intervals(iv): merge overlapping [start,end] intervals (touching ones merge too), return sorted list of lists",
"assert merge_intervals([[1,3],[2,6],[8,10],[15,18]])==[[1,6],[8,10],[15,18]] and merge_intervals([[1,4],[4,5]])==[[1,5]] and merge_intervals([])==[]"
],
[
"lru_cache_sim(capacity, ops): ops is a list of ('put',k,v) or ('get',k); return the list of results of the get ops (-1 if missing) for an LRU cache",
"assert lru_cache_sim(2,[('put',1,1),('put',2,2),('get',1),('put',3,3),('get',2),('get',3)])==[1,-1,3]"
],
[
"parse_csv_line(line): split one CSV line into fields, supporting double-quoted fields that contain commas and escaped quotes (\"\")",
"assert parse_csv_line('a,\"b,c\",d')==['a','b,c','d'] and parse_csv_line('x,\"he said \"\"hi\"\"\"')==['x','he said \"hi\"']"
],
[
"dijkstra(graph, src): graph is a dict node -> list of (neighbor, weight); return dict of shortest distances from src to every reachable node",
"assert dijkstra({'a':[('b',1),('c',4)],'b':[('c',2),('d',5)],'c':[('d',1)],'d':[]},'a')=={'a':0,'b':1,'c':3,'d':4}"
],
[
"lcs_length(a, b): length of the longest common subsequence of two strings",
"assert lcs_length('abcde','ace')==3 and lcs_length('abc','def')==0 and lcs_length('','x')==0 and lcs_length('AGGTAB','GXTXAYB')==4"
],
[
"flatten_dict(d, sep='.'): flatten nested dicts into one dict with joined keys; lists stay as values",
"assert flatten_dict({'a':{'b':1,'c':{'d':2}},'e':3})=={'a.b':1,'a.c.d':2,'e':3} and flatten_dict({'a':[1,2]})=={'a':[1,2]} and flatten_dict({})=={}"
],
[
"spiral_order(m): elements of a 2D list in clockwise spiral order from the top-left",
"assert spiral_order([[1,2,3],[4,5,6],[7,8,9]])==[1,2,3,6,9,8,7,4,5] and spiral_order([[1,2],[3,4],[5,6]])==[1,2,4,6,5,3] and spiral_order([])==[]"
],
[
"topo_sort(n, edges): topological order of nodes 0..n-1 for directed edges (u,v); return [] if there is a cycle; among valid orders choose the smallest node first (lexicographically smallest)",
"assert topo_sort(4,[(0,1),(0,2),(1,3),(2,3)])==[0,1,2,3] and topo_sort(2,[(0,1),(1,0)])==[] and topo_sort(3,[])==[0,1,2]"
],
[
"rate_limiter_sim(limit, window, times): times is a sorted list of request timestamps (seconds); allow a request if fewer than `limit` allowed requests happened in the last `window` seconds (window is (t-window, t]); return list of booleans",
"assert rate_limiter_sim(2,10,[1,2,3,11,12,13])==[True,True,False,True,True,False] and rate_limiter_sim(1,5,[0,5,5])==[True,True,False]"
],
[
"evaluate(expr): evaluate an arithmetic expression string with + - * / parentheses, unary minus and spaces, using normal precedence, without using eval/exec; return a float or int",
"assert evaluate('2+3*4')==14 and evaluate('(2+3)*4')==20 and evaluate('-2*(3+1)')==-8 and abs(evaluate('10/4')-2.5)<1e-9 and evaluate(' 7 - 2 - 1 ')==4"
],
[
"word_wrap(text, width): wrap text into lines of at most width characters breaking only at spaces (a word longer than width stays on its own line); return a list of lines",
"assert word_wrap('the quick brown fox',10)==['the quick','brown fox'] and word_wrap('a bb ccc',3)==['a','bb','ccc'] and word_wrap('',5)==[] and word_wrap('abcdefghij k',4)==['abcdefghij','k']"
],
[
"min_coins(coins, amount): fewest coins to make amount, or -1 if impossible",
"assert min_coins([1,2,5],11)==3 and min_coins([2],3)==-1 and min_coins([1],0)==0 and min_coins([186,419,83,408],6249)==20"
],
[
"group_anagrams(words): group words that are anagrams; return a sorted list of sorted groups (each group sorted alphabetically)",
"assert group_anagrams(['eat','tea','tan','ate','nat','bat'])==[['ate','eat','tea'],['bat'],['nat','tan']]"
],
[
"number_to_words(n): English words for 0 <= n < 1000000, no 'and', hyphenate 21-99 (e.g. 'one hundred twenty-three')",
"assert number_to_words(0)=='zero' and number_to_words(123)=='one hundred twenty-three' and number_to_words(1000)=='one thousand' and number_to_words(90017)=='ninety thousand seventeen' and number_to_words(999999)=='nine hundred ninety-nine thousand nine hundred ninety-nine'"
],
[
"next_permutation(a): return the next lexicographic permutation of the list a (new list), or the sorted ascending list if a is the last permutation",
"assert next_permutation([1,2,3])==[1,3,2] and next_permutation([3,2,1])==[1,2,3] and next_permutation([1,1,5])==[1,5,1] and next_permutation([1])==[1]"
],
[
"bank_sim(ops): ops are tuples ('open',name), ('deposit',name,amt), ('withdraw',name,amt), ('transfer',src,dst,amt); a withdraw or transfer that would overdraw, or that uses an unknown account, is rejected; return (balances dict, number of rejected ops)",
"assert bank_sim([('open','a'),('open','b'),('deposit','a',100),('withdraw','a',30),('transfer','a','b',50),('withdraw','b',80),('deposit','z',5)])==({'a':20,'b':50},2)"
],
[
"matrix_det(m): determinant of a square matrix (list of lists of ints) as an int, exact for ints (no floating point error)",
"assert matrix_det([[1,2],[3,4]])==-2 and matrix_det([[2]])==2 and matrix_det([[6,1,1],[4,-2,5],[2,8,7]])==-306 and matrix_det([[1,2,3],[4,5,6],[7,8,9]])==0"
],
[
"valid_sudoku(board): board is 9 lists of 9 chars ('1'-'9' or '.'); True if no digit repeats in any row, column or 3x3 box (empty cells ignored)",
"b=[list(r) for r in ['53..7....','6..195...','.98....6.','8...6...3','4..8.3..1','7...2...6','.6....28.','...419..5','....8..79']]\nassert valid_sudoku(b)\nb[0][0]='8'\nassert not valid_sudoku(b)"
],
[
"minimum_window(s, t): shortest substring of s containing every character of t (with multiplicity); '' if none",
"assert minimum_window('ADOBECODEBANC','ABC')=='BANC' and minimum_window('a','aa')=='' and minimum_window('a','a')=='a'"
]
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

const CANDIDATES = ['qwen/qwen3.5-coder-next','qwen/qwen3-coder-next','qwen/qwen3-coder-480b-a35b-instruct','qwen/qwen3-coder-30b-a3b-instruct','qwen/qwen2.5-coder-32b-instruct','qwen/qwen3-next-80b-a3b-instruct','qwen/qwen3.5-397b-a17b','qwen/qwen4-35b-a3b','deepseek-ai/deepseek-v3.2','deepseek-ai/deepseek-v3.1','deepseek-ai/deepseek-r1','deepseek-ai/deepseek-v4','deepseek-ai/deepseek-coder-6.7b-instruct','mistralai/devstral-2-123b-instruct-2512'];
async function accessProbe({ url, key, log }) {
  const ok = [];
  await Promise.all(CANDIDATES.map(async m => {
    try {
      const r = await fetch(url + '/chat/completions', { method: 'POST', signal: AbortSignal.timeout(40000), headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: m, messages: [{ role: 'user', content: 'Say OK' }], max_tokens: 8, stream: false }) });
      if (r.ok) { ok.push(m); log(`[BENCH] access ${m}: AVAILABLE`); }
      else log(`[BENCH] access ${m}: HTTP ${r.status} ${(await r.text()).replace(/\s+/g, ' ').slice(0, 90)}`);
    } catch (e) { log(`[BENCH] access ${m}: ${String(e.message).slice(0, 50)}`); }
  }));
  return ok;
}
module.exports = { benchModel, accessProbe, TASKS };
