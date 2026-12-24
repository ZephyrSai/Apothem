// Apothem for the browser - turns Lua pack scripts into JavaScript functions.
// Values: nil is undefined, tables are Table objects, several results at once are plain arrays.
export class Table {
    constructor() { this.a = []; this.m = null; this.mt = null; }
    raw(k) { if (typeof k === 'number') { if (k > 0 && k <= this.a.length && k % 1 === 0) return this.a[k - 1]; } return this.m ? this.m.get(k) : undefined; }
    get(k) { const v = this.raw(k); if (v !== undefined || !this.mt) return v; const h = this.mt.raw('__index'); return h === undefined ? undefined : typeof h === 'function' ? one(h(this, k)) : index(h, k); }
    set(k, v) {
        const a = this.a; if (typeof k === 'number') { if (k !== k) throw new LuaError('table index is NaN'); const n = a.length; if (k > 0 && k <= n && k % 1 === 0) { if (v === undefined && k === n) { a.pop(); while (a.length && a[a.length - 1] === undefined) a.pop(); } else a[k - 1] = v; return; }
            if (k === n + 1) { if (v === undefined) return; a.push(v); if (this.m) { this.m.delete(k); for (let j = k + 1, x; (x = this.m.get(j)) !== undefined; ++j) { a.push(x); this.m.delete(j); } } return; } }
        else if (k === undefined) throw new LuaError('table index is nil');
        if (v === undefined) { if (this.m) this.m.delete(k); } else (this.m || (this.m = new Map())).set(k, v);
    }
}
export class LuaError extends Error { }
export const one = v => Array.isArray(v) ? v[0] : v;
const many = v => Array.isArray(v) ? v : [v], truth = v => v !== undefined && v !== false;
const kind = v => v === undefined ? 'nil' : typeof v === 'number' ? 'number' : typeof v === 'string' ? 'string' : typeof v === 'boolean' ? 'boolean' : typeof v === 'function' ? 'function' : 'table';
const bad = m => { throw new LuaError(m); };
export const tonum = v => typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !isNaN(+v) ? +v : undefined;
const N = v => { if (typeof v === 'number') return v; const n = tonum(v); return n === undefined ? bad(`attempt to perform arithmetic on a ${kind(v)} value`) : n; };
export function text(n) {                                       // numbers as Lua writes them: %.14g
    if (Number.isInteger(n) && Math.abs(n) < 1e14) return Object.is(n, -0) ? '-0' : String(n); if (n !== n) return 'nan'; if (n === Infinity) return 'inf'; if (n === -Infinity) return '-inf';
    const e = Math.floor(Math.log10(Math.abs(+n.toExponential(13)))); if (e < -5 + 1 || e >= 14) { let [m, x] = n.toExponential(13).split('e'); if (m.includes('.')) m = m.replace(/\.?0+$/, ''); const s = x[0], d = x.slice(1); return m + 'e' + s + d.padStart(2, '0'); }
    let s = n.toFixed(Math.max(0, 13 - e)); if (s.includes('.')) s = s.replace(/\.?0+$/, ''); return s;
}
const S = v => typeof v === 'string' ? v : typeof v === 'number' ? text(v) : bad(`attempt to concatenate a ${kind(v)} value`), cat = (a, b) => S(a) + S(b);
export const tostr = v => v === undefined ? 'nil' : typeof v === 'number' ? text(v) : typeof v === 'string' ? v : typeof v === 'boolean' ? String(v) : kind(v);
const index = (o, k) => o instanceof Table ? o.get(k) : typeof o === 'string' ? strings.get(k) : bad(`attempt to index a ${kind(o)} value${typeof k === 'string' ? ` (field "${k}")` : ''}`);
const setindex = (o, k, v) => { if (!(o instanceof Table)) bad(`attempt to index a ${kind(o)} value${typeof k === 'string' ? ` (field "${k}")` : ''}`); if (o.mt && o.raw(k) === undefined) { const h = o.mt.raw('__newindex'); if (typeof h === 'function') { h(o, k, v); return; } if (h) { setindex(h, k, v); return; } } o.set(k, v); };
const less = (a, b) => typeof a === 'number' && typeof b === 'number' || typeof a === 'string' && typeof b === 'string' ? a < b : bad(`attempt to compare ${kind(a)} with ${kind(b)}`);
const upto = (a, b) => typeof a === 'number' && typeof b === 'number' || typeof a === 'string' && typeof b === 'string' ? a <= b : bad(`attempt to compare ${kind(a)} with ${kind(b)}`);
const size = v => v instanceof Table ? v.a.length : typeof v === 'string' ? v.length : bad(`attempt to get length of a ${kind(v)} value`);
const fun = (f, name) => typeof f === 'function' ? f : f instanceof Table && f.mt && f.mt.raw('__call') ? (...a) => f.mt.raw('__call')(f, ...a) : bad(`attempt to call ${name ? `"${name}"` : 'a value'} (a ${kind(f)} value)`);
const lmod = (a, b) => { const r = a % b; return r !== 0 && r < 0 !== b < 0 ? r + b : r; };
const build = (items, pairs, tail) => { const t = new Table(); for (let i = 0; i < items.length; ++i) if (items[i] !== undefined || i < items.length - 1) t.a.push(items[i]); if (tail) for (const v of tail) t.a.push(v); while (t.a.length && t.a[t.a.length - 1] === undefined) t.a.pop(); for (let i = 0; i < pairs.length; i += 2) if (pairs[i + 1] !== undefined) t.set(pairs[i], pairs[i + 1]); return t; };
const table = o => { const t = new Table(); for (const k in o) t.set(k, o[k]); return t; };
const strings = table({ len: s => s.length, sub: (s, i = 1, j = -1) => { const n = s.length; if (i < 0) i = Math.max(1, n + i + 1); else if (i < 1) i = 1; if (j < 0) j = n + j + 1; return s.slice(i - 1, Math.max(i - 1, j)); }, upper: s => s.toUpperCase(), lower: s => s.toLowerCase(), rep: (s, n) => s.repeat(Math.max(0, n)), byte: (s, i = 1) => i <= s.length ? s.charCodeAt(i - 1) : undefined, char: (...c) => String.fromCharCode(...c), reverse: s => [...s].reverse().join(''),
    format: (f, ...a) => { let i = 0; return f.replace(/%(-?0?\d*)(?:\.(\d+))?([dioxXfgsc%])/g, (_, w, p, c) => { if (c === '%') return '%'; const v = a[i++]; let s = c === 's' ? tostr(v) : c === 'f' ? N(v).toFixed(p === undefined ? 6 : +p) : c === 'g' ? text(N(v)) : c === 'c' ? String.fromCharCode(v) : c === 'x' ? Math.trunc(N(v)).toString(16) : c === 'X' ? Math.trunc(N(v)).toString(16).toUpperCase() : String(Math.trunc(N(v))); const n = Math.abs(+w || 0); return w[0] === '-' ? s.padEnd(n) : s.padStart(n, w[0] === '0' ? '0' : ' '); }); } });

// ---------------------------------------------------------------- reading
const words = new Set('and break do else elseif end false for function goto if in local nil not or repeat return then true until while'.split(' '));
function lex(src) {
    const out = []; let i = 0, line = 1; const n = src.length; if (src.startsWith('#')) while (i < n && src[i] !== '\n') ++i;
    const long = at => { let e = at + 1; while (src[e] === '=') ++e; if (src[e] !== '[') return null; const close = ']' + '='.repeat(e - at - 1) + ']', q = src.indexOf(close, e + 1); if (q < 0) bad(`unfinished long text at line ${line}`); let s = src.slice(e + 1, q); i = q + close.length; line += s.split('\n').length - 1; return s.replace(/^\r?\n/, ''); };
    while (i < n) {
        const c = src[i];
        if (c === '\n') { ++line; ++i; } else if (c <= ' ' || c === '\uFEFF') ++i;
        else if (c === '-' && src[i + 1] === '-') { i += 2; if (src[i] !== '[' || long(i) === null) while (i < n && src[i] !== '\n') ++i; }
        else if (/[A-Za-z_]/.test(c)) { let j = i + 1; while (j < n && /\w/.test(src[j])) ++j; const w = src.slice(i, j); out.push({ t: words.has(w) ? w : 'name', v: w, line }); i = j; }
        else if (/\d/.test(c) || c === '.' && /\d/.test(src[i + 1])) { const m = /^(0[xX][\da-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)/.exec(src.slice(i, i + 60)); out.push({ t: 'num', v: Number(m[0]), line }); i += m[0].length; }
        else if (c === '"' || c === "'") { let s = '', j = i + 1; for (; ; ++j) { if (j >= n || src[j] === '\n') bad(`unfinished text at line ${line}`); if (src[j] === c) break; if (src[j] === '\\') { const e = src[++j], q = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v' }; if (/\d/.test(e)) { const m = /^\d{1,3}/.exec(src.slice(j, j + 3))[0]; s += String.fromCharCode(+m); j += m.length - 1; } else s += e in q ? q[e] : e; if (e === '\n') ++line; } else s += src[j]; } out.push({ t: 'str', v: s, line }); i = j + 1; }
        else { let s; if (c === '[' && (s = long(i)) !== null) { out.push({ t: 'str', v: s, line }); continue; } const three = src.slice(i, i + 3), two = src.slice(i, i + 2), op = three === '...' ? three : ['..', '==', '~=', '<=', '>=', '::'].includes(two) ? two : c; if (!'+-*/%^#=<>(){}[];:,.~'.includes(op[0])) bad(`unexpected "${c}" at line ${line}`); out.push({ t: op, v: op, line }); i += op.length; }
    }
    out.push({ t: 'end of file', v: '', line }); return out;
}

// ---------------------------------------------------------------- writing JavaScript
const PRI = { or: [1, 1], and: [2, 2], '<': [3, 3], '>': [3, 3], '<=': [3, 3], '>=': [3, 3], '~=': [3, 3], '==': [3, 3], '..': [5, 4], '+': [6, 6], '-': [6, 6], '*': [7, 7], '/': [7, 7], '%': [7, 7], '^': [10, 9] };
function translate(src, holes) {
    const T = lex(src), cells = new Map(); let p = 0, uid = 0, scope = null, temps = [[]], vararg = [true];
    const at = t => T[p].t === t, take = t => at(t) && (++p, true), need = t => { if (!at(t)) bad(`"${t}" expected near "${T[p].v || T[p].t}" at line ${T[p].line}`); return T[p++]; };
    const open = () => { scope = { up: scope, v: new Map() }; }, shut = () => { scope = scope.up; }, local = n => { const j = '_' + n + '$' + ++uid; scope.v.set(n, j); return j; }, find = n => { for (let s = scope; s; s = s.up) if (s.v.has(n)) return s.v.get(n); return null; };
    const temp = () => { const t = 't$' + ++uid; temps[temps.length - 1].push(t); return t; }, cell = n => { if (!cells.has(n)) cells.set(n, 'g$' + cells.size); return cells.get(n) + '.v'; };
    const flatten = e => e.multi ? `one(${e.js})` : e.js, num = e => e.num ? e.js : `N(${flatten(e)})`, bool = e => e.bool ? e.js : `truth(${flatten(e)})`;
    const list = es => { if (!es.length) return ''; const l = es[es.length - 1], head = es.slice(0, -1).map(flatten); return [...head, l.multi ? `...many(${l.js})` : l.js].join(','); };
    const fnBody = (names, va) => { open(); temps.push([]); vararg.push(va); const ps = names.map(local); const b = block('end'); need('end'); const t = temps.pop(); vararg.pop(); shut(); return `((${[...ps, ...(va ? ['...va$'] : [])].join(',')})=>{tick();${t.length ? `let ${t.join(',')};` : ''}${b}})`; };
    const func = self => { need('('); const names = self ? ['self'] : []; let va = false; if (!at(')')) do { if (take('...')) { va = true; break; } names.push(need('name').v); } while (take(',')); need(')'); return { js: fnBody(names, va) }; };
    const exprs = () => { const r = [expr()]; while (take(',')) r.push(expr()); return r; };
    function tableCtor() { need('{'); const items = [], pairs = []; let tail = null; while (!at('}')) { tail = null; if (at('[')) { ++p; const k = flatten(expr()); need(']'); need('='); pairs.push(k, flatten(expr())); } else if (at('name') && T[p + 1].t === '=') { const k = JSON.stringify(T[p].v); p += 2; pairs.push(k, flatten(expr())); } else { const e = expr(); if (e.multi && (at('}'))) tail = `many(${e.js})`; else items.push(flatten(e)); } if (!take(',') && !take(';')) break; } need('}'); return { js: `build([${items}],[${pairs}]${tail ? ',' + tail : ''})` }; }
    function primary() {
        let e; if (at('name')) { const n = T[p++].v, l = find(n); e = { js: l || cell(n), set: true, name: n }; } else if (take('(')) { e = { js: flatten(expr()) }; e = { js: `(${e.js})` }; need(')'); } else bad(`unexpected "${T[p].v || T[p].t}" at line ${T[p].line}`);
        for (; ;) {
            if (take('.')) { const k = need('name').v; e = { o: flatten(e), k: JSON.stringify(k), set: true, name: k }; e.js = `index(${e.o},${e.k})`; }
            else if (at('[')) { ++p; const k = flatten(expr()); need(']'); e = { o: flatten(e), k, set: true }; e.js = `index(${e.o},${k})`; }
            else if (take(':')) { const k = need('name').v, t = temp(), a = args(); e = { js: `fun(index(${t}=${flatten(e)},${JSON.stringify(k)}),${JSON.stringify(k)})(${t}${a ? ',' + a : ''})`, multi: true }; }
            else if (at('(') || at('str') || at('{')) { const a = args(); e = { js: `fun(${flatten(e)}${e.name ? ',' + JSON.stringify(e.name) : ''})(${a})`, multi: true, call: true }; }
            else return e;
            if (e.multi) e.call = true;
        }
    }
    function args() { if (at('str')) return JSON.stringify(T[p++].v); if (at('{')) return tableCtor().js; need('('); const r = at(')') ? [] : exprs(); need(')'); return list(r); }
    function simple() {
        const t = T[p]; switch (t.t) { case 'num': ++p; return { js: holes && holes.has(t) ? holes.get(t) : t.v < 0 || Object.is(t.v, -0) ? `(${t.v})` : String(t.v), num: true, k: t.v }; case 'str': ++p; return { js: JSON.stringify(t.v) }; case 'nil': ++p; return { js: 'undefined' }; case 'true': ++p; return { js: 'true', bool: true }; case 'false': ++p; return { js: 'false', bool: true };
            case '...': ++p; if (!vararg[vararg.length - 1]) bad('"..." outside a function that takes it'); return { js: 'va$', multi: true }; case '{': return tableCtor(); case 'function': ++p; return func(false); default: return primary(); }
    }
    function expr(limit = 0) {
        let l; if (take('not')) l = { js: `!${bool(expr(8))}`, bool: true }; else if (take('-')) { const e = expr(8); l = { js: `(-${num(e)})`, num: true, k: e.k !== undefined ? -e.k : undefined }; } else if (take('#')) l = { js: `size(${flatten(expr(8))})`, num: true }; else l = simple();
        while (PRI[T[p].t] && PRI[T[p].t][0] > limit) {
            const o = T[p++].t, r = expr(PRI[o][1]);
            if (o === 'and' || o === 'or') { if (l.bool && r.bool) l = { js: `(${l.js}${o === 'and' ? '&&' : '||'}${r.js})`, bool: true }; else { const t = temp(), a = flatten(l), b = flatten(r); l = { js: o === 'and' ? `(truth(${t}=${a})?${b}:${t})` : `(truth(${t}=${a})?${t}:${b})` }; } }
            else if (o === '==' || o === '~=') l = { js: `(${flatten(l)}${o === '==' ? '===' : '!=='}${flatten(r)})`, bool: true };
            else if (o === '<' || o === '<=') l = { js: l.num && r.num ? `(${l.js}${o}${r.js})` : `${o === '<' ? 'less' : 'upto'}(${flatten(l)},${flatten(r)})`, bool: true };
            else if (o === '>' || o === '>=') l = { js: l.num && r.num ? `(${l.js}${o}${r.js})` : `${o === '>' ? 'more' : 'from'}(${flatten(l)},${flatten(r)})`, bool: true };
            else if (o === '..') l = { js: `cat(${flatten(l)},${flatten(r)})` };
            else if (o === '%') l = { js: `lmod(${num(l)},${num(r)})`, num: true }; else if (o === '^') l = { js: `Math.pow(${num(l)},${num(r)})`, num: true }; else l = { js: `(${num(l)}${o}${num(r)})`, num: true };
        }
        return l;
    }
    const store = (e, v) => { if (!e.set) bad(`cannot assign near line ${T[p].line}`); return e.o ? `setindex(${e.o},${e.k},${v});` : `${e.js}=${v};`; };
    function block(...ends) { open(); let s = ''; while (!ends.includes(T[p].t)) { if (at('end of file')) bad(`"${ends[0]}" expected at line ${T[p].line}`); if (take('return')) { let r = 'return;'; if (!ends.includes(T[p].t) && !at(';')) { const e = exprs(); r = e.length === 1 ? `return ${e[0].js};` : `return [${list(e)}];`; } take(';'); s += r; if (!ends.includes(T[p].t)) bad(`"${ends[0]}" expected at line ${T[p].line}`); break; } s += statement(); } shut(); return s; }
    function assign(targets, es, declare) {                      // targets: functions that make the store, called after the values are worked out
        if (targets.length === 1 && es.length === 1) return targets[0](flatten(es[0]));
        const last = es[es.length - 1]; if (es.length < targets.length && last && last.multi) { const t = temp(), v = es.slice(0, -1).map(flatten).map(x => { const q = temp(); return [q, x]; }); let s = v.map(([q, x]) => `${q}=${x};`).join('') + `${t}=many(${last.js});`; targets.forEach((f, i) => { s += f(i < v.length ? v[i][0] : `${t}[${i - v.length}]`); }); return s; }
        const v = es.map(flatten).map(x => [temp(), x]); return v.map(([q, x]) => `${q}=${x};`).join('') + targets.map((f, i) => f(i < v.length ? v[i][0] : 'undefined')).join('');
    }
    function statement() {
        const t = T[p]; switch (t.t) {
            case ';': ++p; return ''; case 'break': ++p; return 'break;'; case 'do': { ++p; const b = block('end'); need('end'); return `{${b}}`; }
            case 'while': { ++p; const c = bool(expr()); need('do'); const b = block('end'); need('end'); return `while(${c}){tick();${b}}`; }
            case 'repeat': { ++p; open(); let s = ''; while (!at('until')) { if (at('end of file')) bad('"until" expected'); s += statement(); } ++p; const c = bool(expr()); shut(); return `for(;;){tick();${s}if(${c})break;}`; }
            case 'if': { ++p; let s = `if(${bool(expr())}){`; need('then'); s += block('elseif', 'else', 'end') + '}'; while (!at('end')) { if (take('elseif')) { s += `else if(${bool(expr())}){`; need('then'); s += block('elseif', 'else', 'end') + '}'; } else { need('else'); s += `else{${block('end')}}`; } } ++p; return s; }
            case 'for': { ++p; const n = need('name').v; if (take('=')) { const a = expr(); need(','); const b = expr(); const c = take(',') ? expr() : { js: '1', num: true, k: 1 }; need('do'); const i = 'i$' + ++uid, e = 'e$' + uid, d = 'd$' + uid; open(); const v = local(n), body = block('end'); shut(); need('end'); const up = holes ? undefined : c.k; return `for(let ${i}=${num(a)},${e}=${num(b)},${d}=${num(c)};${up > 0 ? `${i}<=${e}` : up < 0 ? `${i}>=${e}` : `${d}>0?${i}<=${e}:${i}>=${e}`};${i}+=${d}){tick();let ${v}=${i};${body}}`; }
                const names = [n]; while (take(',')) names.push(need('name').v); need('in'); const es = exprs(); need('do'); const q = 'q$' + ++uid; open(); const vs = names.map(local), body = block('end'); shut(); need('end'); return `{const ${q}=[${list(es)}];for(;;){tick();const r$=many(fun(${q}[0],"for iterator")(${q}[1],${q}[2]));if(r$[0]===undefined)break;${q}[2]=r$[0];let ${vs.map((v, i) => `${v}=r$[${i}]`).join(',')};${body}}}`; }
            case 'function': { ++p; let n = need('name').v, l = find(n), e = { js: l || cell(n), set: true }, self = false; while (at('.') || at(':')) { self = T[p++].t === ':'; const k = JSON.stringify(need('name').v); e = { o: e.js, k, js: `index(${e.js},${k})`, set: true }; if (self) break; } return store(e, func(self).js); }
            case 'local': { ++p; if (take('function')) { const j = local(need('name').v); return `let ${j};${j}=${func(false).js};`; } const names = [need('name').v]; while (take(',')) names.push(need('name').v); const es = take('=') ? exprs() : []; if (!es.length) return names.map(n => `let ${local(n)};`).join(''); if (names.length === 1 && es.length === 1) { const v = flatten(es[0]); return `let ${local(names[0])}=${v};`; } let js = null; const made = []; const s = assign(names.map(() => v => { made.push(v); return ''; }), es); js = names.map((n, i) => `let ${local(n)}=${made[i]};`).join(''); return s + js; }
            default: { const e = primary(); if (at('=') || at(',')) { const t = [e]; while (take(',')) t.push(primary()); need('='); return assign(t.map(x => v => store(x, v)), exprs()); } if (!e.call) bad(`unexpected "${T[p].v || T[p].t}" at line ${T[p].line}`); return e.js + ';'; }
        }
    }
    const body = block('end of file'), t = temps.pop(); return { js: (t.length ? `let ${t.join(',')};` : '') + body, cells };
}

const more = (a, b) => less(b, a), from = (a, b) => upto(b, a), tools = { index, setindex, one, many, truth, N, cat, less, upto, more, from, size, fun, lmod, build }, names = Object.keys(tools), vals = Object.values(tools);
export class Lua {
    constructor() { this.g = new Map(); this.count = 0; this.limit = 3e6; this.depth = 0; this.cache = new Map(); this.tick = () => { if (++this.count > this.limit) bad('the script took too long'); }; this.std(); }
    cell(n) { let c = this.g.get(n); if (!c) this.g.set(n, c = { v: undefined }); return c; } get(n) { return this.cell(n).v; } set(n, v) { this.cell(n).v = v; }
    compile(src, params = [], holes = null) { const { js, cells } = translate(src, holes); const f = new Function(...names, 'tick', ...cells.values(), `"use strict";return (${params.length ? params.join(',') : ''}${params.length ? ',' : ''}...va$)=>{${js}}`); return f(...vals, this.tick, ...[...cells.keys()].map(n => this.cell(n))); }
    // Short scripts made on the fly differ only in their numbers: translate each shape once and pass the numbers in.
    snippet(src) {
        if (/["'\\]|\[\[|--|\bfor\b/.test(src)) { let f = this.cache.get(src); if (!f) this.cache.set(src, f = this.compile(src)); f(); return; }
        const nums = [], key = src.replace(/(^|[^\w.])((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)(?![\w.])/g, (_, a, n) => { nums.push(+n); return a + '\x01'; }); let f = this.cache.get(key);
        if (!f) { let i = 0; const ps = nums.map((_, k) => 'h$' + k), holes = new Map(), src2 = key.replace(/\x01/g, () => '0'); const has = holes.has.bind(holes); void has; f = this.compile(src2, ps, { has: t => { t.h ??= i++; return true; }, get: t => 'h$' + t.h }); this.cache.set(key, f); }
        f(...nums);
    }
    call(f, ...a) { if (this.depth === 0) this.count = 0; ++this.depth; try { return f(...a); } finally { --this.depth; } }
    std() {
        const g = (n, v) => this.set(n, v), next = (t, k) => { let i = 0; if (typeof k === 'number' && k >= 1 && k <= t.a.length) i = k; else if (k !== undefined) i = -1; if (i >= 0) { for (; i < t.a.length; ++i) if (t.a[i] !== undefined) return [i + 1, t.a[i]]; if (t.m) for (const e of t.m) return e; return undefined; } let hit = false; for (const e of t.m || []) { if (hit) return e; hit = e[0] === k; } return undefined; };
        g('math', table({ abs: v => Math.abs(N(v)), acos: v => Math.acos(N(v)), asin: v => Math.asin(N(v)), atan: v => Math.atan(N(v)), atan2: (a, b) => Math.atan2(N(a), N(b)), ceil: v => Math.ceil(N(v)), cos: v => Math.cos(N(v)), cosh: Math.cosh, deg: v => N(v) * (180 / Math.PI), exp: v => Math.exp(N(v)), floor: v => Math.floor(N(v)), fmod: (a, b) => N(a) % N(b), mod: (a, b) => N(a) % N(b), log: v => Math.log(N(v)), log10: v => Math.log10(N(v)), max: (...a) => Math.max(...a.map(N)), min: (...a) => Math.min(...a.map(N)), modf: v => { v = N(v); const i = Math.trunc(v); return [i, v === i ? 0 : v - i]; }, pow: (a, b) => Math.pow(N(a), N(b)), rad: v => N(v) * (Math.PI / 180), sin: v => Math.sin(N(v)), sinh: Math.sinh, sqrt: v => Math.sqrt(N(v)), tan: v => Math.tan(N(v)), tanh: Math.tanh, pi: Math.PI, huge: Infinity, randomseed: () => undefined }));
        g('table', table({ insert: (t, a, ...r) => { if (!r.length) t.set(t.a.length + 1, a); else t.a.splice(a - 1, 0, r[0]); }, remove: (t, i) => { if (!t.a.length) return undefined; if (i === undefined) return t.a.pop(); return t.a.splice(i - 1, 1)[0]; }, concat: (t, s = '', i = 1, j = t.a.length) => t.a.slice(i - 1, j).map(S).join(s), sort: (t, f) => { t.a.sort((a, b) => f ? truth(one(f(a, b))) ? -1 : truth(one(f(b, a))) ? 1 : 0 : less(a, b) ? -1 : less(b, a) ? 1 : 0); }, getn: t => t.a.length, maxn: t => t.a.length }));
        g('string', strings); g('io', new Table()); g('os', table({ time: () => 0, clock: () => 0 })); g('print', () => undefined);
        g('type', v => kind(v)); g('tostring', v => tostr(v)); g('tonumber', (v, b) => b && b !== 10 ? (x => isNaN(x) ? undefined : x)(parseInt(v, b)) : tonum(v)); g('error', m => bad(tostr(m))); g('assert', (v, m, ...r) => truth(v) ? [v, m, ...r] : bad(m === undefined ? 'assertion failed!' : tostr(m)));
        g('ipairs', t => [(q, i) => { const v = index(q, i + 1); return v === undefined ? undefined : [i + 1, v]; }, t instanceof Table ? t : bad('bad argument to "ipairs"'), 0]);
        g('pairs', t => { if (!(t instanceof Table)) bad('bad argument to "pairs"'); let i = 0, it = null; return [() => { while (i < t.a.length) { const v = t.a[i++]; if (v !== undefined) return [i, v]; } if (!it) it = t.m ? t.m.entries() : [][Symbol.iterator](); const r = it.next(); return r.done ? undefined : r.value; }, t, undefined]; }); g('next', next);
        g('select', (n, ...a) => n === '#' ? a.length : a.slice(n < 0 ? n : n - 1)); g('unpack', (t, i = 1, j = t.a.length) => t.a.slice(i - 1, j)); g('setmetatable', (t, m) => { t.mt = m || null; return t; }); g('getmetatable', t => t instanceof Table && t.mt || undefined); g('rawget', (t, k) => t.raw(k)); g('rawset', (t, k, v) => { t.set(k, v); return t; }); g('rawequal', (a, b) => a === b);
        g('pcall', (f, ...a) => { try { return [true, ...many(f(...a))]; } catch (e) { if (this.count > this.limit) throw e; return [false, e.message]; } });
    }
}
