import { ERAS } from './data.js';

const ERA_INDEX = Object.fromEntries(ERAS.map((e, i) => [e, i]));

const ERA_CONTEXT = {
  '60s': {
    avgPointsPerSeason: { C: 35, LW: 30, RW: 30, D: 18 },
    stdevPointsPerSeason: { C: 14, LW: 12, RW: 12, D: 8 },
    avgSavePct: 0.900,
    stdevSavePct: 0.015,
    avgGAA: 2.9,
    stdevGAA: 0.5,
  },
  '70s': {
    avgPointsPerSeason: { C: 46, LW: 38, RW: 38, D: 24 },
    stdevPointsPerSeason: { C: 18, LW: 15, RW: 15, D: 10 },
    avgSavePct: 0.895,
    stdevSavePct: 0.014,
    avgGAA: 3.3,
    stdevGAA: 0.6,
  },
  '80s': {
    avgPointsPerSeason: { C: 58, LW: 46, RW: 46, D: 32 },
    stdevPointsPerSeason: { C: 24, LW: 19, RW: 19, D: 14 },
    avgSavePct: 0.875,
    stdevSavePct: 0.013,
    avgGAA: 3.8,
    stdevGAA: 0.6,
  },
  '90s': {
    avgPointsPerSeason: { C: 48, LW: 40, RW: 40, D: 26 },
    stdevPointsPerSeason: { C: 20, LW: 16, RW: 16, D: 11 },
    avgSavePct: 0.897,
    stdevSavePct: 0.012,
    avgGAA: 3.0,
    stdevGAA: 0.5,
  },
  '2000s': {
    avgPointsPerSeason: { C: 40, LW: 34, RW: 34, D: 22 },
    stdevPointsPerSeason: { C: 17, LW: 14, RW: 14, D: 10 },
    avgSavePct: 0.907,
    stdevSavePct: 0.010,
    avgGAA: 2.65,
    stdevGAA: 0.4,
  },
  '2010s': {
    avgPointsPerSeason: { C: 42, LW: 36, RW: 36, D: 24 },
    stdevPointsPerSeason: { C: 17, LW: 14, RW: 14, D: 10 },
    avgSavePct: 0.913,
    stdevSavePct: 0.009,
    avgGAA: 2.55,
    stdevGAA: 0.35,
  },
  '2020s': {
    avgPointsPerSeason: { C: 44, LW: 37, RW: 37, D: 25 },
    stdevPointsPerSeason: { C: 18, LW: 15, RW: 15, D: 10 },
    avgSavePct: 0.905,
    stdevSavePct: 0.010,
    avgGAA: 2.85,
    stdevGAA: 0.4,
  },
};

export function getEraDistance(playerEra, simEra) {
  return Math.abs(ERA_INDEX[playerEra] - ERA_INDEX[simEra]);
}

export function getPositionPenalty(player, assignedPos) {
  if (!assignedPos || !player.positions.includes(assignedPos)) {
    const isFlex = player.tags?.includes('FLEX');
    if (isFlex) return 0;
    const isGoalieMismatch = assignedPos === 'G' || player.positions.includes('G');
    if (isGoalieMismatch) return 0.35;
    const isDefense = ['LD', 'RD'].includes(assignedPos);
    const isForward = ['C', 'LW', 'RW'].includes(assignedPos);
    const playerIsD = player.positions.some((p) => ['LD', 'RD'].includes(p));
    const playerIsF = player.positions.some((p) => ['C', 'LW', 'RW'].includes(p));
    if (isDefense && playerIsF) return 0.25;
    if (isForward && playerIsD) return 0.25;
    return 0.1;
  }
  return 0;
}

export function getEraPenalty(playerEra, simEra) {
  const dist = getEraDistance(playerEra, simEra);
  if (dist === 0) return 0;
  let penalty = dist * 0.04;
  if (['60s', '70s'].includes(playerEra) && ['2010s', '2020s'].includes(simEra)) {
    penalty += 0.06;
  }
  return penalty;
}

export function getTagBoost(player) {
  let off = 0;
  let def = 0;
  const tags = player.tags ?? [];
  if (tags.includes('OFF_ANCHOR')) off += 0.08;
  if (tags.includes('DEF_ANCHOR')) def += 0.08;
  if (tags.includes('TIMELESS')) {
    off += 0.04;
    def += 0.04;
  }
  if (tags.includes('CHAMPION')) def += 0.03;
  return { off, def };
}

function zScore(value, mean, stdev) {
  if (!stdev) return 0;
  return (value - mean) / stdev;
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function zToRating(z) {
  return Math.round(clamp(60 + z * 12, 60, 99));
}

function per82(total, gamesPlayed) {
  if (!total || !gamesPlayed) return 0;
  return (total / gamesPlayed) * 82;
}

function resolveAssignedPos(player, assignedPos) {
  if (assignedPos && (player.positions.includes(assignedPos) || assignedPos === 'G')) return assignedPos;
  return player.positions[0] || 'C';
}

function getPosKey(assignedPos) {
  if (assignedPos === 'G') return 'G';
  if (['LD', 'RD'].includes(assignedPos)) return 'D';
  if (['C', 'LW', 'RW'].includes(assignedPos)) return assignedPos;
  return 'C';
}

function rateForward(player, assignedPos, simEra) {
  const ctx = ERA_CONTEXT[simEra] ?? ERA_CONTEXT['60s'];
  const pos = getPosKey(assignedPos);
  const posPenalty = getPositionPenalty(player, assignedPos);
  const eraPenalty = getEraPenalty(player.era, simEra);
  const multiplier = Math.max(0.55, 1 - posPenalty - eraPenalty);
  const tags = getTagBoost(player);

  const scoring = zScore((player.ppg ?? 0) * 82, ctx.avgPointsPerSeason[pos], ctx.stdevPointsPerSeason[pos]);
  const playmaking = zScore((player.apg ?? 0) / Math.max(player.ppg ?? 0.1, 0.1), 0.58, 0.10);
  const defense = zScore((player.pm ?? 0) * 82, 0, 14);
  const physicality = zScore((player.hits ?? 0) / 82, 130, 60) * 0.5;

  const weights = pos === 'C'
    ? { scoring: 0.30, playmaking: 0.20, defense: 0.25, faceoffs: 0.10, physicality: 0.15 }
    : { scoring: 0.40, playmaking: 0.15, defense: 0.20, faceoffs: 0.05, physicality: 0.20 };

  const composite =
    scoring * weights.scoring +
    playmaking * weights.playmaking +
    defense * weights.defense +
    physicality * weights.physicality;

  const offensive = zToRating(composite * 0.9 * multiplier + tags.off * 0.9);
  const defensive = zToRating(defense * 0.8 * multiplier + tags.def * 0.6);
  const overall = zToRating(composite * multiplier + tags.off * 0.4 + tags.def * 0.2);

  return {
    offense: offensive,
    defense: defensive,
    overall,
    gpg: player.gpg ?? 0,
    apg: player.apg ?? 0,
    ppg: player.ppg ?? 0,
    pm: player.pm ?? 0,
    isGoalie: false,
  };
}

function rateDefenseman(player, assignedPos, simEra) {
  const ctx = ERA_CONTEXT[simEra] ?? ERA_CONTEXT['60s'];
  const posPenalty = getPositionPenalty(player, assignedPos);
  const eraPenalty = getEraPenalty(player.era, simEra);
  const multiplier = Math.max(0.55, 1 - posPenalty - eraPenalty);
  const tags = getTagBoost(player);

  const offense = zScore((player.ppg ?? 0) * 82, ctx.avgPointsPerSeason.D, ctx.stdevPointsPerSeason.D);
  const defense = zScore((player.pm ?? 0) * 82, 0, 14);
  const physicality = zScore((player.hits ?? 0) / 82, 130, 60) * 0.5;
  const mobility = clamp(defense * 0.3 + offense * 0.3, -3, 3);

  const composite = defense * 0.40 + offense * 0.30 + physicality * 0.20 + mobility * 0.10;
  const overall = zToRating(composite * multiplier + tags.def * 0.4 + tags.off * 0.2);

  return {
    offense: zToRating(offense * 0.9 * multiplier + tags.off * 0.4),
    defense: zToRating(defense * 0.9 * multiplier + tags.def * 0.6),
    overall,
    gpg: player.gpg ?? 0,
    apg: player.apg ?? 0,
    ppg: player.ppg ?? 0,
    pm: player.pm ?? 0,
    isGoalie: false,
  };
}

function rateGoalie(player, simEra) {
  const ctx = ERA_CONTEXT[simEra] ?? ERA_CONTEXT['60s'];
  const tags = getTagBoost(player);
  const efficiency = player.sv !== undefined
    ? zScore(player.sv, ctx.avgSavePct, ctx.stdevSavePct)
    : -zScore(player.gaa ?? ctx.avgGAA, ctx.avgGAA, ctx.stdevGAA);
  const workload = zScore((player.w ?? 25) / 40, 0.5, 0.13);
  const recognition = clamp((player.tags?.includes('DEF_ANCHOR') ? 1 : 0) + (player.tags?.includes('TIMELESS') ? 1 : 0), 0, 3);
  const composite = efficiency * 0.45 + workload * 0.25 + recognition * 0.20;
  const overall = zToRating(composite + tags.def * 0.3);

  return {
    offense: 0,
    defense: overall,
    overall,
    sv: player.sv ?? 0.9,
    gaa: player.gaa ?? 3,
    isGoalie: true,
  };
}

export function ratePlayer(player, assignedPos, simEra) {
  const resolvedPos = resolveAssignedPos(player, assignedPos);
  if (resolvedPos === 'G' || player.positions.includes('G')) {
    return rateGoalie(player, simEra);
  }
  if (player.positions.some((pos) => ['LD', 'RD'].includes(pos))) {
    return rateDefenseman(player, resolvedPos, simEra);
  }
  return rateForward(player, resolvedPos, simEra);
}

export function rateTeam(roster, simEra) {
  const entries = roster.filter(Boolean);
  if (entries.length === 0) {
    return { offense: 0, defense: 0, overall: 0, breakdown: {} };
  }

  let totalOff = 0;
  let totalDef = 0;
  let goalieRating = 0;
  let skaterCount = 0;
  const breakdown = { gpg: 0, apg: 0, ppg: 0, pm: 0, sv: 0, gaa: 0 };

  for (const slot of entries) {
    const r = ratePlayer(slot.player, slot.position, simEra);
    if (r.isGoalie) {
      goalieRating = r.defense;
      breakdown.sv = r.sv;
      breakdown.gaa = r.gaa;
    } else {
      totalOff += r.offense;
      totalDef += r.defense;
      skaterCount++;
      breakdown.gpg += r.gpg ?? 0;
      breakdown.apg += r.apg ?? 0;
      breakdown.ppg += r.ppg ?? 0;
      breakdown.pm += r.pm ?? 0;
    }
  }

  if (skaterCount > 0) {
    breakdown.gpg /= skaterCount;
    breakdown.apg /= skaterCount;
    breakdown.ppg /= skaterCount;
    breakdown.pm /= skaterCount;
  }

  const offense = totalOff / Math.max(skaterCount, 1);
  const defense = (totalDef / Math.max(skaterCount, 1)) * 0.6 + goalieRating * 0.4;
  const overall = offense * 0.55 + defense * 0.45;

  return { offense, defense, overall, breakdown };
}

export function normalizeStat(value, min, max) {
  return Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
}
