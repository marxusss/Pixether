// SPDX-License-Identifier: MPL-2.0
// Contains or derives from TypeGPU Kit Falling Sand (MIT), Copyright (c) 2026 Software Mansion.
// Upstream license: public/THIRD_PARTY_LICENSES/TypeGPU-Kit-MIT.txt.
/** What a cell holds, in its low byte. */
export const Matter = {
  empty: 0,
  rock: 1,
  sand: 2,
  water: 3,
  lava: 4,
  obsidian: 5,
  // Retired upstream material IDs are reserved so packed-cell IDs stay stable.
  wood: 6,
  burning: 7,
  fire: 8,
  smoke: 9,
  steam: 10,
  crystal: 11,
  ash: 12,
  spring: 13,
  drain: 14,
  panel: 15,
  inlay: 16,
  sky: 17,
  lettering: 18,
  accent: 19,
  boundary: 20,
  lamp: 21,
  sun: 22,
  shard: 23,
  mist: 24,
  cloudVapour: 25,
  windTrace: 26,
  window: 27,
  gauge: 28,
  daylightWindow: 29,
  lightning: 30,
  dew: 31,
  weatherSnow: 32,
};

/** Brush commands share a numeric payload with material IDs. Non-material commands are intercepted before material lookup. */
export const Brush = {
  erase: Matter.empty,
  rock: Matter.rock,
  snow: Matter.sand,
  water: Matter.water,
  lava: Matter.lava,
  pickaxe: 21,
  bolt: 100,
  boltLeader: 101,
  boltFork: 102,
  boltMolten: 103,
};
