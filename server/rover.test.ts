import { it, expect } from "vitest";
import { trace, sites, advise } from "../client/src/moon/flight";

it("keeps landings equal to the sum of the individual hops", () => {
  for (let wheels = 1; wheels <= 3; wheels++)
    for (let power = 1; power <= 6; power++) {
      const path = trace(wheels, power);
      expect(path).toHaveLength(power);
      path.forEach((p, i) => expect(p - (path[i - 1] ?? 0)).toBe(wheels));
    }
});
it.each(sites)("has a solution to $name with its available batteries", s => {
  expect([1, 2, 3].some(n => trace(n, s.limit).includes(s.flag))).toBe(true);
});
it.each([4, 6, 12])("supports multiple designs for flag %i", flag => {
  expect(
    [1, 2, 3].filter(n => trace(n, 6).includes(flag)).length
  ).toBeGreaterThanOrEqual(2);
});
it("offers a usable next change for a miss", () => {
  expect(advise(6, 2, 2, 6)).toContain("Add power");
  expect(advise(6, 2, 4, 6)).toContain("less power");
  expect(advise(9, 2, 4, 4)).toContain("different wheels");
  expect(advise(10, 1, 3, 5)).toContain("different wheels");
  expect(advise(10, 2, 5, 5)).toContain("Right on");
});
it("rejects impossible parts", () => {
  expect(() => trace(0, 1)).toThrow();
  expect(() => trace(1, 7)).toThrow();
  expect(() => trace(2.2, 1)).toThrow();
});
