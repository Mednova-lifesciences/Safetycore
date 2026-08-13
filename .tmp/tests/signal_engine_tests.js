import * as assert from 'assert';
import { calculatePRR, calculateROR, calculateExpectedCount } from '../src/lib/signal-detection-engine';
function almostEqual(a, b, tol = 1e-6) {
    if (a === null)
        throw new Error('Expected non-null value');
    return Math.abs(a - b) <= tol;
}
function testPRRNormal() {
    // From example: A=10, B=30, C=5, D=55 -> PRR approx 3.0 (as in earlier fixture)
    const table = { A: 10, B: 30, C: 5, D: 55 };
    const res = calculatePRR(table, 3, 30);
    assert(res.error === null, `Unexpected error: ${res.error}`);
    if (!almostEqual(res.value, 3.0, 1e-3))
        throw new Error(`PRR value mismatch ${res.value} != 3.0`);
    console.log('PRR normal test passed:', res.value, res.ci_lower, res.ci_upper);
}
function testPRRZeroControl() {
    const table = { A: 5, B: 25, C: 0, D: 0 };
    const res = calculatePRR(table, 3, 30);
    if (res.value !== null)
        throw new Error('Expected null PRR when control proportion zero');
    console.log('PRR zero-control test passed');
}
function testRORNormal() {
    const table = { A: 10, B: 30, C: 5, D: 55 };
    const res = calculateROR(table, 3, 30);
    assert(res.error === null, `Unexpected error: ${res.error}`);
    console.log('ROR normal test passed:', res.value, res.ci_lower, res.ci_upper);
}
function testExpectedCount() {
    const table = { A: 10, B: 30, C: 5, D: 55 };
    const expected = calculateExpectedCount(table);
    if (Math.abs(expected - 6.0) > 1e-6)
        throw new Error(`Expected count mismatch ${expected} != 6.0`);
    console.log('Expected count test passed:', expected);
}
async function runAll() {
    testPRRNormal();
    testPRRZeroControl();
    testRORNormal();
    testExpectedCount();
    console.log('All statistical engine tests passed');
}
runAll().catch((err) => {
    console.error('Tests failed:', err);
    process.exit(1);
});
