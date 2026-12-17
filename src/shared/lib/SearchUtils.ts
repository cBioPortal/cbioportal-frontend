/**
 * Case-insensitive search used by free-text filter inputs.
 *
 * The pattern is treated as a regular expression so that searches such as
 * `^TCGA` or `TP53|KRAS` keep working. Text that is not a valid regular
 * expression, e.g. a group name containing `(` or `+`, is matched literally
 * instead of throwing.
 *
 * `text` is converted to a string the same way `RegExp.prototype.test` does,
 * because some table columns pass rendered values such as arrays.
 */
export function matchesSearchPattern(text: string, pattern: string): boolean {
    const value = String(text);
    let regex: RegExp;
    try {
        regex = new RegExp(pattern, 'i');
    } catch (e) {
        return value.toLowerCase().includes(pattern.toLowerCase());
    }
    return regex.test(value);
}
