/**
 * A table's own entry for `key`, or undefined. A plain object answers names it never held from Object.prototype:
 * `TABLE['constructor']` is the Object function, `TABLE['__proto__']` is Object.prototype, `'toString' in TABLE` is true.
 * So every table read with a word a member typed, a server or another node sent, or a stored post holds goes through
 * here (guide search crashed on "constructor", #3478). Moved here from search-terms.ts (its one helper, made generic) so
 * every module and both apps share it.
 */
export function own<V>(table: Readonly<Record<string, V>>, key: string): V | undefined {
    return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
}
