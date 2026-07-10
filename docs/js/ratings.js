import { ERA_CONTEXT, ERA_INDEX, ERA_LEAGUE_GPG } from './data.js';

const BASELINE_TEAM_GPG = 3.0;
const BASELINE_SCORING_ERA = '90s';
const NEUTRAL_HITS_PER_GAME = 1.6;
const NEUTRAL_PIMS_PER_GAME = 0.75;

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
  // Tags are currently informational only and should not affect ratings.
  return { off: 0, def: 0 };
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

function hasPerGameMetric(perGameField, totalField, gamesPlayedField, player) {
  if (typeof player?.[perGameField] === 'number') return true;
  const total = player?.[totalField];
  const gp = player?.[gamesPlayedField] ?? player?.gp;
  return typeof total === 'number' && typeof gp === 'number' && gp > 0;
}

function safePerGameFromTotals(perGameField, totalField, gamesPlayedField, player, fallback = 0) {
  if (typeof player?.[perGameField] === 'number') return player[perGameField];
  const total = player?.[totalField];
  const gp = player?.[gamesPlayedField] ?? player?.gp;
  if (typeof total === 'number' && typeof gp === 'number' && gp > 0) return total / gp;
  return fallback;
}

function getPerGameMetric(perGameField, totalField, gamesPlayedField, player, neutralValue = 0) {
  const known = hasPerGameMetric(perGameField, totalField, gamesPlayedField, player);
  return {
    known,
    value: safePerGameFromTotals(perGameField, totalField, gamesPlayedField, player, neutralValue),
  };
}

function getLeagueGoalsPerTeam(era) {
  return ERA_LEAGUE_GPG[era] ?? BASELINE_TEAM_GPG;
}

function getEraAdjustedPerGame(valuePerGame, playerEra) {
  const leagueGpg = getLeagueGoalsPerTeam(playerEra);
  const correction = BASELINE_TEAM_GPG / Math.max(leagueGpg, 0.1);
  return (valuePerGame ?? 0) * correction;
}

function getEraAdjustedPointsPer82(player) {
  const adjustedPpg = getEraAdjustedPerGame(player.ppg ?? 0, player.era);
  return adjustedPpg * 82;
}

function softCapRating(rating, start, factor) {
  if (rating <= start) return rating;
  return Math.round(start + (rating - start) * factor);
}

function getDefenseValueMetric(player) {
  const adjustedPoints82 = getEraAdjustedPointsPer82(player);
  const pmPer82 = (player.pm ?? 0) * 82;
  const shgPerGame = safePerGameFromTotals('shgpg', 'shg', 'gp', player, 0);
  const shaPerGame = safePerGameFromTotals('shapg', 'sha', 'gp', player, 0);
  const shImpactPer82 = (shgPerGame + shaPerGame) * 82;
  const dvm = adjustedPoints82 * 1.4 + pmPer82 * 0.7 + shImpactPer82 * 2.2;
  return { dvm, adjustedPoints82 };
}

function getGritScore(player) {
  const pimsPerGame = getPerGameMetric('pimpg', 'pim', 'gp', player, NEUTRAL_PIMS_PER_GAME).value;
  const shgPerGame = safePerGameFromTotals('shgpg', 'shg', 'gp', player, 0);
  const shaPerGame = safePerGameFromTotals('shapg', 'sha', 'gp', player, 0);
  const hitsPerGame = getPerGameMetric('hpg', 'hits', 'gp', player, NEUTRAL_HITS_PER_GAME).value;
  const gwgPerGame = safePerGameFromTotals('gwgpg', 'gwg', 'gp', player, 0);
  const ppgGoalsPerGame = safePerGameFromTotals('ppgGoalsPerGame', 'ppgGoals', 'gp', player, 0);

  const evGoalsPerGame = Math.max(0, (player.gpg ?? 0) - ppgGoalsPerGame);
  const evGoalRatio = (player.gpg ?? 0) > 0 ? evGoalsPerGame / player.gpg : 0.55;

  const raw =
    pimsPerGame * 18 +
    (shgPerGame + shaPerGame) * 110 +
    evGoalRatio * 25 +
    hitsPerGame * 7 +
    gwgPerGame * 40;

  return Math.round(clamp(raw, 0, 100));
}

function toNormalizedTrait(value, min, max) {
  return Math.round(clamp(((value - min) / Math.max(max - min, 1e-6)) * 100, 0, 100));
}

function getSkaterMetrics(player, pos, baselineCtx) {
  const adjustedPoints82 = getEraAdjustedPointsPer82(player);
  const adjustedGoals82 = getEraAdjustedPerGame(player.gpg ?? 0, player.era) * 82;
  const adjustedAssists82 = getEraAdjustedPerGame(player.apg ?? 0, player.era) * 82;
  const scoring = zScore(adjustedPoints82, baselineCtx.avgPointsPerSeason[pos], baselineCtx.stdevPointsPerSeason[pos]);
  const goalScoring = zScore(adjustedGoals82, baselineCtx.avgPointsPerSeason[pos] * 0.4, Math.max(5, baselineCtx.stdevPointsPerSeason[pos] * 0.45));
  const playmaking = zScore((player.apg ?? 0) / Math.max(player.ppg ?? 0.1, 0.1), 0.58, 0.10);
  const defense = zScore((player.pm ?? 0) * 82, 0, 14);
  const hitsMetric = getPerGameMetric('hpg', 'hits', 'gp', player, NEUTRAL_HITS_PER_GAME);
  const pimsMetric = getPerGameMetric('pimpg', 'pim', 'gp', player, NEUTRAL_PIMS_PER_GAME);
  const physicality = zScore(hitsMetric.value, NEUTRAL_HITS_PER_GAME, 0.7);
  const pims = zScore(pimsMetric.value, NEUTRAL_PIMS_PER_GAME, 0.45);
  const shgPerGame = safePerGameFromTotals('shgpg', 'shg', 'gp', player, 0);
  const shaPerGame = safePerGameFromTotals('shapg', 'sha', 'gp', player, 0);
  const shImpact = zScore((shgPerGame + shaPerGame) * 82, 1.5, 2.0);
  const ppGoalsPerGame = safePerGameFromTotals('ppgGoalsPerGame', 'ppgGoals', 'gp', player, 0);
  const ppAssistsPerGame = safePerGameFromTotals('ppapg', 'ppa', 'gp', player, 0) + safePerGameFromTotals('ppgAssistsPerGame', 'ppgAssists', 'gp', player, 0);
  const powerPlayImpact = zScore((ppGoalsPerGame + ppAssistsPerGame) * 82, 8, 8);
  const gritScore = getGritScore(player);
  const selkeProxy = clamp(
    Math.max(0, defense) * 0.18 +
    Math.max(0, shImpact) * 0.22,
    0,
    1.5,
  );

  return {
    adjustedPoints82,
    adjustedGoals82,
    adjustedAssists82,
    scoring,
    goalScoring,
    playmaking,
    defense,
    physicality: clamp(physicality, -2, 2.5),
    pims: clamp(pims, -2, 2.5),
    shImpact,
    powerPlayImpact,
    gritScore,
    selkeProxy,
    hasHits: hitsMetric.known,
    hasPims: pimsMetric.known,
  };
}

function pickBestArchetype(candidates) {
  return candidates.reduce((best, current) => (current.overall > best.overall ? current : best));
}

function buildForwardArchetypes(metrics, multiplier, tags) {
  const eliteComposite =
    metrics.scoring * 0.50 +
    metrics.goalScoring * 0.18 +
    metrics.playmaking * 0.14 +
    metrics.powerPlayImpact * 0.14 +
    metrics.defense * 0.04;

  const twoWayComposite =
    metrics.scoring * 0.28 +
    metrics.playmaking * 0.12 +
    metrics.defense * 0.26 +
    metrics.selkeProxy * 0.18 +
    metrics.shImpact * 0.10 +
    metrics.physicality * 0.04 +
    metrics.pims * 0.02;

  const grinderComposite =
    metrics.scoring * 0.28 +
    metrics.goalScoring * 0.08 +
    metrics.defense * 0.16 +
    metrics.physicality * 0.22 +
    metrics.pims * 0.14 +
    metrics.shImpact * 0.04 +
    zScore(metrics.gritScore, 50, 18) * 0.08;

  const eliteOverall = zToRating(eliteComposite * multiplier + tags.off * 0.7 + tags.def * 0.05);
  const twoWayOverall = zToRating(twoWayComposite * multiplier + tags.def * 0.35 + tags.off * 0.15);
  const grinderOverallBase = zToRating(grinderComposite * multiplier + tags.def * 0.12 + tags.off * 0.10);
  const grinderOverall = softCapRating(grinderOverallBase, 85, 0.3);

  return [
    {
      archetype: 'Elite Scorer',
      offense: zToRating((metrics.scoring * 0.72 + metrics.goalScoring * 0.14 + metrics.powerPlayImpact * 0.14) * multiplier + tags.off * 0.85),
      defense: zToRating((metrics.defense * 0.45 + metrics.selkeProxy * 0.15) * multiplier + tags.def * 0.2),
      overall: eliteOverall,
    },
    {
      archetype: 'Two-Way Forward',
      offense: zToRating((metrics.scoring * 0.52 + metrics.playmaking * 0.18 + metrics.shImpact * 0.08) * multiplier + tags.off * 0.3),
      defense: zToRating((metrics.defense * 0.52 + metrics.selkeProxy * 0.28 + metrics.shImpact * 0.10) * multiplier + tags.def * 0.55),
      overall: twoWayOverall,
    },
    {
      archetype: 'Grinder',
      offense: softCapRating(zToRating((metrics.scoring * 0.38 + metrics.goalScoring * 0.08) * multiplier + tags.off * 0.18), 83, 0.4),
      defense: softCapRating(zToRating((metrics.defense * 0.34 + metrics.physicality * 0.24 + metrics.pims * 0.18) * multiplier + tags.def * 0.2), 86, 0.4),
      overall: grinderOverall,
    },
  ];
}

function buildDefenseArchetypes(metrics, multiplier, tags) {
  const offensiveComposite =
    metrics.offense * 0.36 +
    metrics.dvmZ * 0.30 +
    metrics.mobility * 0.16 +
    metrics.defense * 0.10 +
    metrics.powerPlayImpact * 0.08;

  const defensiveComposite =
    metrics.defense * 0.40 +
    metrics.dvmZ * 0.24 +
    metrics.shImpact * 0.14 +
    metrics.physicality * 0.12 +
    metrics.offense * 0.06 +
    metrics.pims * 0.04;

  const twoWayComposite =
    metrics.offense * 0.22 +
    metrics.defense * 0.28 +
    metrics.dvmZ * 0.28 +
    metrics.mobility * 0.10 +
    metrics.shImpact * 0.06 +
    metrics.physicality * 0.06;

  const enforcerComposite =
    metrics.physicality * 0.30 +
    metrics.pims * 0.22 +
    metrics.defense * 0.18 +
    metrics.offense * 0.12 +
    metrics.dvmZ * 0.08 +
    zScore(metrics.gritScore, 50, 18) * 0.10;

  return [
    {
      archetype: 'Offensive Defenseman',
      offense: zToRating((metrics.offense * 0.60 + metrics.dvmZ * 0.25 + metrics.powerPlayImpact * 0.15) * multiplier + tags.off * 0.6),
      defense: zToRating((metrics.defense * 0.40 + metrics.mobility * 0.20) * multiplier + tags.def * 0.2),
      overall: zToRating(offensiveComposite * multiplier + tags.off * 0.45 + tags.def * 0.05),
    },
    {
      archetype: 'Defensive Defenseman',
      offense: zToRating((metrics.offense * 0.28 + metrics.dvmZ * 0.18) * multiplier + tags.off * 0.1),
      defense: zToRating((metrics.defense * 0.56 + metrics.shImpact * 0.14 + metrics.physicality * 0.10) * multiplier + tags.def * 0.65),
      overall: zToRating(defensiveComposite * multiplier + tags.def * 0.5),
    },
    {
      archetype: 'Two-Way Defenseman',
      offense: zToRating((metrics.offense * 0.44 + metrics.dvmZ * 0.18) * multiplier + tags.off * 0.25),
      defense: zToRating((metrics.defense * 0.48 + metrics.dvmZ * 0.18 + metrics.mobility * 0.08) * multiplier + tags.def * 0.4),
      overall: zToRating(twoWayComposite * multiplier + tags.def * 0.3 + tags.off * 0.15),
    },
    {
      archetype: 'Enforcer',
      offense: softCapRating(zToRating((metrics.offense * 0.22 + metrics.physicality * 0.12) * multiplier + tags.off * 0.05), 82, 0.35),
      defense: softCapRating(zToRating((metrics.defense * 0.36 + metrics.physicality * 0.26 + metrics.pims * 0.20) * multiplier + tags.def * 0.25), 87, 0.35),
      overall: softCapRating(zToRating(enforcerComposite * multiplier + tags.def * 0.15), 85, 0.3),
    },
  ];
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
  const baselineCtx = ERA_CONTEXT[BASELINE_SCORING_ERA] ?? ERA_CONTEXT['90s'];
  const pos = getPosKey(assignedPos);
  const posPenalty = getPositionPenalty(player, assignedPos);
  const eraPenalty = getEraPenalty(player.era, simEra);
  const multiplier = Math.max(0.55, 1 - posPenalty - eraPenalty);
  const metrics = getSkaterMetrics(player, pos, baselineCtx);
  const archetypes = buildForwardArchetypes(metrics, multiplier, { off: 0, def: 0 });
  const bestFit = pickBestArchetype(archetypes);

  // Archetype is label-only; core attributes come from neutral blends.
  const baseOffense = zToRating(
    (metrics.scoring * 0.58 + metrics.goalScoring * 0.16 + metrics.playmaking * 0.14 + metrics.powerPlayImpact * 0.12) * multiplier
  );
  const baseDefense = zToRating(
    (metrics.defense * 0.52 + metrics.selkeProxy * 0.30 + metrics.shImpact * 0.12 + metrics.physicality * 0.06) * multiplier
  );
  const baseOverall = Math.round(baseOffense * 0.58 + baseDefense * 0.42);

  const eraAdjustedOffenseScore = toNormalizedTrait(metrics.adjustedPoints82, 12, 120);
  const defensiveValueScore = toNormalizedTrait((player.pm ?? 0) * 82 + metrics.selkeProxy * 8, -25, 40);

  return {
    offense: baseOffense,
    defense: baseDefense,
    overall: clamp(baseOverall, 60, 99),
    eraAdjustedOffenseScore,
    defensiveValueScore,
    gritScore: metrics.gritScore,
    adjustedPoints82: metrics.adjustedPoints82,
    archetype: bestFit.archetype,
    gpg: player.gpg ?? 0,
    apg: player.apg ?? 0,
    ppg: player.ppg ?? 0,
    pm: player.pm ?? 0,
    isGoalie: false,
  };
}

function rateDefenseman(player, assignedPos, simEra) {
  const baselineCtx = ERA_CONTEXT[BASELINE_SCORING_ERA] ?? ERA_CONTEXT['90s'];
  const posPenalty = getPositionPenalty(player, assignedPos);
  const eraPenalty = getEraPenalty(player.era, simEra);
  const multiplier = Math.max(0.55, 1 - posPenalty - eraPenalty);

  const { dvm, adjustedPoints82 } = getDefenseValueMetric(player);
  const offense = zScore(adjustedPoints82, baselineCtx.avgPointsPerSeason.D, baselineCtx.stdevPointsPerSeason.D);
  const defense = zScore((player.pm ?? 0) * 82, 0, 14);
  const hitsMetric = getPerGameMetric('hpg', 'hits', 'gp', player, NEUTRAL_HITS_PER_GAME);
  const pimsMetric = getPerGameMetric('pimpg', 'pim', 'gp', player, NEUTRAL_PIMS_PER_GAME);
  const physicality = zScore(hitsMetric.value, NEUTRAL_HITS_PER_GAME, 0.7);
  const pims = zScore(pimsMetric.value, NEUTRAL_PIMS_PER_GAME, 0.45);
  const gritScore = getGritScore(player);
  const mobility = clamp(defense * 0.3 + offense * 0.3, -3, 3);
  const dvmZ = zScore(dvm, 42, 24);
  const shgPerGame = safePerGameFromTotals('shgpg', 'shg', 'gp', player, 0);
  const shaPerGame = safePerGameFromTotals('shapg', 'sha', 'gp', player, 0);
  const shImpact = zScore((shgPerGame + shaPerGame) * 82, 1.2, 2.0);
  const ppGoalsPerGame = safePerGameFromTotals('ppgGoalsPerGame', 'ppgGoals', 'gp', player, 0);
  const ppAssistsPerGame = safePerGameFromTotals('ppapg', 'ppa', 'gp', player, 0) + safePerGameFromTotals('ppgAssistsPerGame', 'ppgAssists', 'gp', player, 0);
  const powerPlayImpact = zScore((ppGoalsPerGame + ppAssistsPerGame) * 82, 7, 7);

  const archetypes = buildDefenseArchetypes({
    offense,
    defense,
    dvmZ,
    physicality: clamp(physicality, -2, 2.5),
    pims: clamp(pims, -2, 2.5),
    mobility,
    shImpact,
    powerPlayImpact,
    gritScore,
  }, multiplier, { off: 0, def: 0 });
  const bestFit = pickBestArchetype(archetypes);

  // Archetype is label-only; core attributes come from neutral blends.
  const baseOffense = zToRating(
    (offense * 0.42 + dvmZ * 0.30 + mobility * 0.16 + powerPlayImpact * 0.12) * multiplier
  );
  const baseDefense = zToRating(
    (defense * 0.50 + dvmZ * 0.24 + shImpact * 0.12 + physicality * 0.10 + pims * 0.04) * multiplier
  );
  const baseOverall = Math.round(baseOffense * 0.52 + baseDefense * 0.48);

  const eraAdjustedOffenseScore = toNormalizedTrait(adjustedPoints82 * 1.35, 8, 95);
  const defensiveValueScore = toNormalizedTrait(dvm, 5, 120);

  return {
    offense: baseOffense,
    defense: baseDefense,
    overall: clamp(baseOverall, 60, 99),
    eraAdjustedOffenseScore,
    defensiveValueScore,
    gritScore,
    adjustedPoints82,
    archetype: bestFit.archetype,
    gpg: player.gpg ?? 0,
    apg: player.apg ?? 0,
    ppg: player.ppg ?? 0,
    pm: player.pm ?? 0,
    isGoalie: false,
  };
}

function rateGoalie(player, simEra) {
  const ctx = ERA_CONTEXT[simEra] ?? ERA_CONTEXT['60s'];
  const svEfficiency = player.sv !== undefined
    ? zScore(player.sv, ctx.avgSavePct, ctx.stdevSavePct)
    : 0;
  const gaaEfficiency = -zScore(player.gaa ?? ctx.avgGAA, ctx.avgGAA, ctx.stdevGAA);
  const efficiency = player.sv !== undefined
    ? (svEfficiency * 0.5 + gaaEfficiency * 0.5)
    : gaaEfficiency;
  const workload = zScore((player.w ?? 25) / 40, 0.5, 0.13);
  const shutoutImpact = zScore((player.so ?? 0), 4, 4);
  const composite = efficiency * 0.64 + workload * 0.28 + shutoutImpact * 0.08;

  // Reward only truly elite peak seasons (high-efficiency + real workload)
  // without inflating average starters.
  const eliteSvBonus = clamp((svEfficiency - 1.35) * 1.55, 0, 2.8);
  const eliteGaaBonus = clamp((gaaEfficiency - 1.25) * 1.35, 0, 2.4);
  const eliteWorkloadBonus = clamp((workload - 0.25) * 0.9, 0, 1.6);
  const eliteBonus = eliteSvBonus + eliteGaaBonus + eliteWorkloadBonus;

  const overall = clamp(zToRating(composite) + eliteBonus, 60, 99);

  return {
    offense: 0,
    defense: overall,
    overall,
    eraAdjustedOffenseScore: 0,
    defensiveValueScore: toNormalizedTrait(overall, 60, 99),
    gritScore: 0,
    adjustedPoints82: 0,
    sv: player.sv ?? 0.9,
    gaa: player.gaa ?? 3,
    so: player.so ?? 0,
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
