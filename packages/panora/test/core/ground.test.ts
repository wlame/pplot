import { expect, test } from "bun:test";
import { groundLevels } from "../../src/core/ground";

const SIZE = 24;

test("two levels are returned: the coarser one in full, the finer one fading in", () => {
  // The map is 24 * 16 * 1.5 pixels wide: the finer spacing is 36, half-way through its range.
  const [coarse, fine] = groundLevels(0, 0, SIZE * 16 * 1.5, SIZE);
  expect(fine!.spacing).toBeCloseTo(36, 10);
  expect(coarse!.spacing).toBeCloseTo(72, 10);
  expect(coarse!.strength).toBe(1);
  expect(fine!.strength).toBeCloseTo(0.5, 10);
});

test("the finer spacing always stays between the size and twice the size", () => {
  for (const width of [10, 100, 777, 5000, 123456, 9e8]) {
    const [, fine] = groundLevels(0, 0, width, SIZE);
    expect(fine!.spacing).toBeGreaterThanOrEqual(SIZE);
    expect(fine!.spacing).toBeLessThan(2 * SIZE);
    expect(fine!.strength).toBeGreaterThanOrEqual(0);
    expect(fine!.strength).toBeLessThan(1);
  }
});

test("zooming in is continuous: a full finer level becomes the next coarser level", () => {
  // Just before the switch the finer level is almost full, with a spacing of almost 48.
  const [, before] = groundLevels(0, 0, SIZE * 32 - 0.001, SIZE);
  expect(before!.spacing).toBeCloseTo(48, 2);
  expect(before!.strength).toBeCloseTo(1, 3);
  // Just after, the same marks are the coarser level, and a new finer level starts at zero.
  const [coarse, after] = groundLevels(0, 0, SIZE * 32 + 0.001, SIZE);
  expect(coarse!.spacing).toBeCloseTo(48, 2);
  expect(after!.spacing).toBeCloseTo(24, 2);
  expect(after!.strength).toBeCloseTo(0, 3);
});

test("the pattern is fixed to the map: it moves with the map's corner", () => {
  const width = SIZE * 16;
  const [coarse, fine] = groundLevels(10, -5, width, SIZE);
  expect(fine!.offsetX).toBeCloseTo(10, 10);
  expect(fine!.offsetY).toBeCloseTo(SIZE - 5, 10);
  expect(coarse!.offsetX).toBeCloseTo(10, 10);
  // A corner far to the left gives the same pattern as one a whole number of steps nearer.
  const far = groundLevels(10 - 48 * 1000, -5, width, SIZE);
  expect(far[1]!.offsetX).toBeCloseTo(10, 6);
  // Every mark of the coarser level is also a mark of the finer level.
  expect((coarse!.offsetX - fine!.offsetX) % fine!.spacing).toBeCloseTo(0, 10);
});

test("nothing is drawn when the numbers cannot be trusted", () => {
  expect(groundLevels(0, 0, 0, SIZE)).toEqual([]);
  expect(groundLevels(0, 0, -5, SIZE)).toEqual([]);
  expect(groundLevels(Number.NaN, 0, 100, SIZE)).toEqual([]);
  expect(groundLevels(0, 0, Number.POSITIVE_INFINITY, SIZE)).toEqual([]);
  expect(groundLevels(0, 0, 100, 0)).toEqual([]);
  // So far away that a fraction of a pixel is lost: the pattern would shake.
  expect(groundLevels(-1e13, 0, 1e14, SIZE)).toEqual([]);
});
