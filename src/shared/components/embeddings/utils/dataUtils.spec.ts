import { assert } from 'chai';
import {
    calculateContextPointBoost,
    calculateDataBounds,
    calculatePointScale,
    calculateSparseMapPointFactor,
    medianNearestNeighborDistance,
} from './dataUtils';
import { EmbeddingPoint } from '../EmbeddingTypes';

const REFERENCE_SPACING = 0.0323;

function grid(count: number, spacing: number, originX = 0): EmbeddingPoint[] {
    const side = Math.ceil(Math.sqrt(count));
    const points: EmbeddingPoint[] = [];
    for (let i = 0; i < count; i++) {
        points.push({
            x: originX + (i % side) * spacing,
            y: Math.floor(i / side) * spacing,
        } as EmbeddingPoint);
    }
    return points;
}

describe('medianNearestNeighborDistance', () => {
    it('measures the spacing of a regular grid', () => {
        assert.closeTo(
            medianNearestNeighborDistance(grid(400, 0.5))!,
            0.5,
            1e-9
        );
    });

    it('ignores duplicate coordinates', () => {
        const points = grid(100, 0.5);
        assert.closeTo(
            medianNearestNeighborDistance([...points, ...points])!,
            0.5,
            1e-9
        );
    });

    it('is undefined without two distinct points', () => {
        assert.isUndefined(medianNearestNeighborDistance([]));
        assert.isUndefined(
            medianNearestNeighborDistance([
                { x: 1, y: 1 } as EmbeddingPoint,
                { x: 1, y: 1 } as EmbeddingPoint,
            ])
        );
    });
});

describe('calculatePointScale', () => {
    it('leaves a map at the reference spacing unscaled', () => {
        assert.closeTo(
            calculatePointScale(grid(50000, REFERENCE_SPACING)),
            1,
            0.01
        );
    });

    it('grows with the spacing between neighbours', () => {
        assert.closeTo(
            calculatePointScale(grid(1000, REFERENCE_SPACING * 18)),
            18,
            0.01
        );
    });

    it('stays small for tight clusters spread over a wide range', () => {
        const clusters = [
            ...grid(300, REFERENCE_SPACING * 2),
            ...grid(300, REFERENCE_SPACING * 2, 100),
        ];
        assert.closeTo(calculatePointScale(clusters), 2, 0.01);
    });

    it('returns 1 for empty or single-point data', () => {
        assert.equal(calculatePointScale([]), 1);
        assert.equal(
            calculatePointScale([{ x: 1, y: 1 } as EmbeddingPoint]),
            1
        );
    });
});

describe('calculateContextPointBoost', () => {
    it('leaves a map as dense as the H&E one unchanged', () => {
        assert.equal(calculateContextPointBoost(50871), 1);
    });

    it('grows as the point count drops', () => {
        assert.closeTo(calculateContextPointBoost(12500), 2, 1e-9);
    });

    it('is capped for sparse maps', () => {
        assert.equal(calculateContextPointBoost(959), 3);
    });

    it('returns 1 for no points', () => {
        assert.equal(calculateContextPointBoost(0), 1);
    });
});

describe('calculateSparseMapPointFactor', () => {
    it('leaves a map as dense as the H&E one unchanged', () => {
        assert.equal(calculateSparseMapPointFactor(50871), 1);
    });

    it('shrinks points on sparser maps, down to half size', () => {
        assert.closeTo(calculateSparseMapPointFactor(3125), 0.5, 1e-9);
        assert.equal(calculateSparseMapPointFactor(1133), 0.5);
        const mid = calculateSparseMapPointFactor(10000);
        assert.isAbove(mid, 0.5);
        assert.isBelow(mid, 1);
    });

    it('falls back to 1 for an empty map', () => {
        assert.equal(calculateSparseMapPointFactor(0), 1);
    });
});

describe('calculateDataBounds', () => {
    // 20 wide, 10 tall.
    const points = [
        { x: 0, y: 0 },
        { x: 20, y: 10 },
    ] as EmbeddingPoint[];

    it('centres on the data', () => {
        const bounds = calculateDataBounds(points, {
            width: 1000,
            height: 1000,
        });
        assert.equal(bounds.centerX, 10);
        assert.equal(bounds.centerY, 5);
    });

    it('fits the canvas it is given, by its tighter side', () => {
        // Width-bound: 900px for 20 units.
        assert.closeTo(
            calculateDataBounds(points, { width: 1000, height: 1000 }).zoom,
            Math.log2(900 / 20),
            1e-9
        );
        // Height-bound: 270px for 10 units.
        assert.closeTo(
            calculateDataBounds(points, { width: 1000, height: 300 }).zoom,
            Math.log2(270 / 10),
            1e-9
        );
    });

    it('zooms in further on a bigger canvas', () => {
        const small = calculateDataBounds(points, { width: 600, height: 300 });
        const big = calculateDataBounds(points, { width: 2400, height: 1200 });
        assert.closeTo(big.zoom - small.zoom, 2, 1e-9);
    });
    it('handles maps with more points than fit in a function call', () => {
        const count = 200000;
        const many = Array.from({ length: count }, (_, i) => ({
            x: i,
            y: -i,
        })) as EmbeddingPoint[];

        const bounds = calculateDataBounds(many, {
            width: 1000,
            height: 1000,
        });

        assert.equal(bounds.centerX, (count - 1) / 2);
        assert.equal(bounds.centerY, -(count - 1) / 2);
    });
});
