// Compact, distinct labels for numeric axis ticks.

const SUPERSCRIPT_DIGITS: { [c: string]: string } = {
    '-': '⁻',
    '0': '⁰',
    '1': '¹',
    '2': '²',
    '3': '³',
    '4': '⁴',
    '5': '⁵',
    '6': '⁶',
    '7': '⁷',
    '8': '⁸',
    '9': '⁹',
};

function superscript(n: number): string {
    return String(n)
        .split('')
        .map(c => SUPERSCRIPT_DIGITS[c] ?? c)
        .join('');
}

function compact(
    n: number,
    divisor: number,
    suffix: string,
    decimals: number
): string {
    return `${Number((n / divisor).toFixed(decimals))}${suffix}`;
}

// k/M labels get `decimals` decimals, values in [0.01, 1000) get up to
// `decimals + extraDecimals`, and smaller values `decimals + 2` significant
// digits.
function formatTickWithPrecision(
    t: number,
    decimals: number,
    extraDecimals: number
): string {
    const abs = Math.abs(t);
    if (abs >= 1e6) {
        return compact(t, 1e6, 'M', decimals);
    }
    if (abs >= 1e3) {
        return compact(t, 1e3, 'k', decimals);
    }
    if (t === 0 || abs >= 0.01) {
        return `${Number(t.toFixed(decimals + extraDecimals))}`;
    }
    const exp = Math.floor(Math.log10(abs));
    const mantissa = Number((t / Math.pow(10, exp)).toPrecision(decimals + 2));
    return mantissa === 1
        ? `10${superscript(exp)}`
        : `${mantissa}×10${superscript(exp)}`;
}

// Most decimals a k/M tick label will use to tell ticks apart.
const MAX_TICK_DECIMALS = 6;

export interface ValueTickFormatOptions {
    // Round labels to the fewest decimals that keep the ticks distinct, even
    // when that rounds a tick value (26.01, 95.77, 165.53 → 26, 96, 166).
    // Without it, values below 1000 keep up to 3 decimals.
    roundToDistinct?: boolean;
}

// Short value-axis tick label: 1.5k, 2M, 0.05, 10⁻⁶, 2×10⁻⁴. Matches Victory's
// tickFormat(tick, index, ticks) signature: when all ticks are given, uses the
// fewest decimals that keep every label distinct (e.g. 1M, 1.005M, 1.01M) and
// don't round a nonzero tick to 0.
export function formatValueTick(
    t: number,
    _index?: number,
    ticks?: number[],
    options: ValueTickFormatOptions = {}
): string {
    const [minDecimals, extraDecimals] = options.roundToDistinct
        ? [0, 0]
        : [1, 2];
    const allTicks = ticks && ticks.length > 1 ? ticks : [t];
    for (let d = minDecimals; d < MAX_TICK_DECIMALS; d++) {
        const labels = allTicks.map(x =>
            formatTickWithPrecision(x, d, extraDecimals)
        );
        const roundsToZero = allTicks.some(
            (x, i) => x !== 0 && labels[i] === '0'
        );
        if (!roundsToZero && new Set(labels).size === labels.length) {
            return formatTickWithPrecision(t, d, extraDecimals);
        }
    }
    return formatTickWithPrecision(t, MAX_TICK_DECIMALS, extraDecimals);
}
