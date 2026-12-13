export const sites = [
  {
    name: "First sprout",
    flag: 6,
    limit: 6,
    hint: "Try counting by twos. How many hops reach six?",
  },
  {
    name: "Crater crossing",
    flag: 10,
    limit: 5,
    hint: "Five hops are all we have. Try a wheel that goes farther each time.",
  },
  {
    name: "The ridge",
    flag: 9,
    limit: 4,
    hint: "Twos skip over nine. Try counting by threes.",
  },
] as const;
export const seeds = ["Sun star", "Berry bells", "Sky bloom"] as const;
export function trace(stride: number, charges: number) {
  if (
    !Number.isInteger(stride) ||
    stride < 1 ||
    stride > 3 ||
    !Number.isInteger(charges) ||
    charges < 1 ||
    charges > 6
  )
    throw Error("Invalid build");
  return Array.from({ length: charges }, (_, i) => stride * (i + 1));
}
export function advise(
  goal: number,
  stride: number,
  charges: number,
  limit: number
) {
  const distance = stride * charges;
  const delta = goal - distance;
  if (!delta)
    return `Right on the flag! ${charges} hops of ${stride} made ${goal}.`;
  const gap = Math.abs(delta);
  const result = `You landed on ${distance}. ${gap} ${gap === 1 ? "step" : "steps"} ${delta > 0 ? "short" : "past the flag"}.`;
  if (goal % stride || goal > stride * limit)
    return result + " Try different wheels.";
  return result + (delta > 0 ? " Add power." : " Try less power.");
}
