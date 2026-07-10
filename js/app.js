import {
  ERAS,
  ERA_INFO,
  POSITIONS,
  POSITION_LABELS,
  PLAYERS,
  REQUIRED_ERAS,
  getPlayerSeasonMap,
  getTeamName,
  getPlayersForSpin,
  getRandomSpin,
} from './data.js';
import { ratePlayer, rateTeam, normalizeStat } from './ratings.js';
import { simulateSeason } from './simulation.js';

const state = {
  screen: 'home',
  simEra: null,
  draftRound: 0,
  roster: [],
  spinResult: null,
  spinUsed: false,
  respinUsed: false,
  selectedPlayer: null,
  selectedPosition: null,
  showStats: true,
  showRatings: false,
  ratingMode: 'decade',
  seasonReveal: 'watch',
  filterPos: 'ALL',
  searchQuery: '',
  lastResult: null,
};

let globalEventsBound = false;
const app = document.getElementById('app');
const peakSeasonProfileCache = new Map();
const peakImpactContextCache = new Map();
const PLAYER_PRIMARY_POS_BY_ID = new Map(PLAYERS.map((player) => [player.id, player.positions ?? []]));

function clampValue(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function seasonStartYear(seasonLabel) {
  const match = String(seasonLabel ?? '').match(/(\d{4})/);
  return match ? Number(match[1]) : null;
}

function getScheduledGamesForSeason(seasonLabel) {
  const year = seasonStartYear(seasonLabel);
  if (!year) return 82;
  if (year <= 1966) return 70;
  if (year === 1967) return 74;
  if (year === 1968) return 76;
  if (year >= 1969 && year <= 1973) return 78;
  if (year >= 1974 && year <= 1991) return 80;
  if (year === 1992 || year === 1993) return 84;
  if (year === 1994) return 48;
  if (year === 2012) return 48;
  if (year === 2019) return 70;
  if (year === 2020) return 56;
  return 82;
}

function getImpactContextForEra(era) {
  if (peakImpactContextCache.has(era)) {
    return peakImpactContextCache.get(era);
  }

  const eraSeasonMap = getPlayerSeasonMap(era);
  const teamGoalsBySeasonTeam = new Map();
  const teamDefensePmBySeasonTeam = new Map();
  const maxGoalieGpBySeason = new Map();

  for (const [playerId, rows] of Object.entries(eraSeasonMap)) {
    const positions = PLAYER_PRIMARY_POS_BY_ID.get(playerId) ?? [];
    const isGoalie = positions.includes('G');
    const isDefense = !isGoalie && positions.some((pos) => ['LD', 'RD'].includes(pos));

    for (const row of rows) {
      const season = row?.season;
      const team = row?.team;
      const gp = row?.gp ?? 0;
      if (!season || !team) continue;

      if (isGoalie) {
        const maxGp = maxGoalieGpBySeason.get(season) ?? 0;
        if (gp > maxGp) maxGoalieGpBySeason.set(season, gp);
        continue;
      }

      const goals = typeof row.g === 'number' ? row.g : 0;
      const seasonTeamKey = `${season}|${team}`;
      teamGoalsBySeasonTeam.set(seasonTeamKey, (teamGoalsBySeasonTeam.get(seasonTeamKey) ?? 0) + goals);

      if (isDefense) {
        const defenseEntry = teamDefensePmBySeasonTeam.get(seasonTeamKey) ?? { totalPm: 0, count: 0 };
        defenseEntry.totalPm += typeof row.pm === 'number' ? row.pm : 0;
        defenseEntry.count += 1;
        teamDefensePmBySeasonTeam.set(seasonTeamKey, defenseEntry);
      }
    }
  }

  const leagueShareAggregate = new Map();
  for (const [playerId, rows] of Object.entries(eraSeasonMap)) {
    const positions = PLAYER_PRIMARY_POS_BY_ID.get(playerId) ?? [];
    if (positions.includes('G')) continue;

    for (const row of rows) {
      const season = row?.season;
      const team = row?.team;
      const gp = row?.gp ?? 0;
      if (!season || !team || gp <= 0) continue;

      const seasonTeamKey = `${season}|${team}`;
      const teamGoals = teamGoalsBySeasonTeam.get(seasonTeamKey) ?? 0;
      const estimatedTeamPoints = teamGoals * 2.7;
      if (estimatedTeamPoints <= 0) continue;

      const points = typeof row.pts === 'number' ? row.pts : ((row.g ?? 0) + (row.a ?? 0));
      const share = points / estimatedTeamPoints;

      const agg = leagueShareAggregate.get(season) ?? { total: 0, count: 0 };
      agg.total += share;
      agg.count += 1;
      leagueShareAggregate.set(season, agg);
    }
  }

  const leagueAvgShareBySeason = new Map();
  for (const [season, agg] of leagueShareAggregate.entries()) {
    leagueAvgShareBySeason.set(season, agg.count ? (agg.total / agg.count) : 0.1);
  }

  const teamAvgDefensePmBySeasonTeam = new Map();
  for (const [key, entry] of teamDefensePmBySeasonTeam.entries()) {
    teamAvgDefensePmBySeasonTeam.set(key, entry.count ? (entry.totalPm / entry.count) : 0);
  }

  const context = {
    teamGoalsBySeasonTeam,
    teamAvgDefensePmBySeasonTeam,
    leagueAvgShareBySeason,
    maxGoalieGpBySeason,
  };

  peakImpactContextCache.set(era, context);
  return context;
}

function render() {
  app.innerHTML = `
    <div class="top-bar">
      <div class="logo">ERA PUCK</div>
      <button class="btn" id="howToPlayBtn">How to Play</button>
    </div>
    <p class="subtitle">Hockey Sim Across Eras · 82-0 Challenge</p>

    <div id="homeScreen" class="screen ${state.screen === 'home' ? 'active' : ''}"></div>
    <div id="draftScreen" class="screen ${state.screen === 'draft' ? 'active' : ''}"></div>
    <div id="lineupScreen" class="screen ${state.screen === 'lineup' ? 'active' : ''}"></div>
    <div id="simScreen" class="screen ${state.screen === 'sim' ? 'active' : ''}"></div>
    <div id="resultsScreen" class="screen ${state.screen === 'results' ? 'active' : ''}"></div>

    <div class="footer">
      Era Puck is an unofficial fan project and is not affiliated with, endorsed by, or licensed by the NHL or any of its teams. Player names and statistics are historical public record used for informational and entertainment purposes only.
    </div>
    <div class="version">v1.1.1</div>

    <div class="modal-overlay" id="howToModal">
      <div class="modal">
        <div class="modal-header">
          <div class="modal-title">How to Play</div>
          <button class="modal-close" id="closeModal">&times;</button>
        </div>
        ${howToContent()}
      </div>
    </div>
  `;

  renderHome();
  renderDraft();
  renderLineup();
  renderSim();
  renderResults();
  bindGlobalEvents();
}

function howToContent() {
  const rules = [
    ['Pick Your Simulation Era', 'Choose a decade (60s–2020s). The sim uses that era\'s pace and scoring environment.'],
    ['Spin to Draft', 'Each round, spin for a random NHL franchise and decade. Pick one player from that team\'s pool. You get <strong>one respin</strong> per draft.'],
    ['Fill 6 Spots', 'Build your starting six: <strong>C, LW, RW, LD, RD, G</strong>. Each position locks after you draft.'],
    ['Era Diversity', 'To simulate, your lineup must include at least one player from each decade: <strong>60s, 70s, 80s, 90s, 2000s, 2010s</strong>.'],
    ['Positional Fit', 'Natural position = no penalty. One slot off = -10%. Way out of position = -25%. <strong>FLEX</strong> elites can play anywhere.'],
    ['Era Modifier', 'Players perform best in their home decade. Penalties grow the further they are from their era — old-school legends struggle more in modern sims.'],
    ['Archetypes', 'Players are labeled by role (<strong>Offensive</strong>, <strong>Defensive</strong>, <strong>Two-Way</strong>, <strong>Enforcer</strong>) based on their season profile. Labels do not directly change attributes.'],
    ['Chase 82-0', 'Simulate a full 82-game NHL season. Your team rating (goals, assists, plus/minus, save %, GAA) determines wins. Can you go perfect?'],
  ];
  return rules.map(([title, text], i) => `
    <div class="rule-item">
      <div class="rule-num">${i + 1}. ${title.toUpperCase()}</div>
      <div class="rule-text">${text}</div>
    </div>
  `).join('');
}

function renderHome() {
  const el = document.getElementById('homeScreen');
  const selectedEra = state.lastResult ? state.lastResult.era : ERAS[0];
  const eraData = ERA_INFO[selectedEra];

  el.innerHTML = `
    <div class="era-display-image" style="background-image: url('./images/${selectedEra}.png')"></div>

    <div class="era-display-info">
      <div class="era-display-label">SIMULATION ERA</div>
      <div class="era-display-name">${selectedEra}</div>
      <div class="era-display-years">${eraData.years}</div>
      <div class="era-display-description">${eraData.description}</div>
      <div class="era-display-action">CURRENT ERA - ${selectedEra.toUpperCase()} PLAYERS AT FULL STRENGTH</div>
    </div>

    <div class="era-slider-container">
      <div class="era-slider">
        ${ERAS.map((era, idx) => `
          <button class="era-dent ${era === selectedEra ? 'active' : ''}" data-era="${era}" title="${era}"></button>
        `).join('')}
      </div>
    </div>

    <div class="menu-stack">
      <button class="btn btn-block btn-primary" id="startDraftBtn">Start Draft</button>
      <button class="btn btn-block" id="randomEraBtn">Random Era</button>
      <button class="btn btn-block" id="showStatsToggle">Show Stats: ${state.showStats ? 'ON' : 'OFF'}</button>
      <button class="btn btn-block" id="showRatingsToggle">Show Ratings: ${state.showRatings ? 'ON' : 'OFF'}</button>
      <button class="btn btn-block" id="ratingModeToggle">Rating Mode: ${state.ratingMode === 'decade' ? 'Decade Avg' : 'Peak Season'}</button>
      <button class="btn btn-block" id="revealToggle">Season Reveal: ${state.seasonReveal === 'watch' ? 'Watch' : 'Instant'}</button>
    </div>
  `;

  el.querySelectorAll('.era-dent').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.lastResult = { era: btn.dataset.era };
      renderHome();
    });
  });
  el.querySelector('#startDraftBtn').addEventListener('click', () => startDraft(selectedEra));
  el.querySelector('#randomEraBtn').addEventListener('click', () => {
    state.lastResult = { era: ERAS[Math.floor(Math.random() * ERAS.length)] };
    renderHome();
  });
  el.querySelector('#showStatsToggle').addEventListener('click', () => {
    state.showStats = !state.showStats;
    render();
  });
  el.querySelector('#showRatingsToggle').addEventListener('click', () => {
    state.showRatings = !state.showRatings;
    render();
  });
  el.querySelector('#ratingModeToggle').addEventListener('click', () => {
    state.ratingMode = state.ratingMode === 'decade' ? 'peak' : 'decade';
    render();
  });
  el.querySelector('#revealToggle').addEventListener('click', () => {
    state.seasonReveal = state.seasonReveal === 'watch' ? 'instant' : 'watch';
    render();
  });
}

function startDraft(era) {
  state.simEra = era;
  state.draftRound = 0;
  state.roster = [];
  state.spinResult = null;
  state.spinUsed = false;
  state.respinUsed = false;
  state.selectedPlayer = null;
  state.selectedPosition = null;
  state.searchQuery = '';
  state.filterPos = 'ALL';
  state.lastResult = null;
  state.screen = 'draft';
  render();
}

function getOpenPositions() {
  const filled = new Set(state.roster.map((r) => r.position));
  return POSITIONS.filter((p) => !filled.has(p));
}

function getCoveredEras() {
  return new Set(state.roster.map((r) => r.player.era));
}

function renderDraft() {
  const el = document.getElementById('draftScreen');
  if (!el) return;

  const openPos = getOpenPositions();
  const covered = getCoveredEras();
  const round = state.draftRound + 1;

  el.innerHTML = `
    <div class="draft-header">
      <div class="draft-round">Draft Round ${round} of 6</div>
      <div class="draft-era-badge">Sim Era: ${state.simEra}</div>
    </div>

    <div class="era-tracker">
      ${REQUIRED_ERAS.map((era) => {
        const cls = covered.has(era) ? 'covered' : 'needed';
        return `<span class="era-chip ${cls}">${era}${covered.has(era) ? ' ✓' : ''}</span>`;
      }).join('')}
    </div>

    <div class="roster-bar">
      ${POSITIONS.map((pos) => {
        const slot = state.roster.find((r) => r.position === pos);
        return `
          <div class="roster-slot ${slot ? 'filled' : ''}">
            <div class="pos">${pos}</div>
            ${slot ? `<div class="name">${slot.player.name}</div><div class="era-tag">${slot.player.era}</div>` : '<div class="name" style="color:var(--muted)">—</div>'}
          </div>
        `;
      }).join('')}
    </div>

    ${!state.spinUsed ? renderSpinPhase() : renderPickPhase(openPos)}
  `;

  bindDraftEvents(openPos);
}

function renderRespinControls(sr) {
  if (!sr) return '';
  return `
    <div style="display:flex;flex-direction:column;gap:0.4rem;margin:0.75rem 0 0.5rem">
      <button class="btn btn-block" id="respinEraBtn" ${state.respinUsed ? 'disabled' : ''}>
        Respin Era (keep ${getTeamName(sr.team.id, sr.era)})
      </button>
      <button class="btn btn-block" id="respinTeamBtn" ${state.respinUsed ? 'disabled' : ''}>
        Respin Team (keep ${sr.era})
      </button>
      <div class="respin-note ${state.respinUsed ? 'used' : ''}">
        ${state.respinUsed ? 'Respin used' : 'Choose one respin: keep team or keep era'}
      </div>
    </div>
  `;
}

function normalizePlayerName(name) {
  return (name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizeSeasonKey(key) {
  return (key ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\d+$/, '')
    .replace(/[^a-z]/g, '');
}

function getSeasonKeysForPlayer(player) {
  const seasonMap = getPlayerSeasonMap(player.era);
  const directIds = PLAYERS
    .filter((entry) => entry.era === player.era && normalizePlayerName(entry.name) === normalizePlayerName(player.name))
    .map((entry) => entry.id);

  const normalizedNameKey = normalizePlayerName(player.name).replace(/[^a-z]/g, '');
  const matchingSeasonKeys = Object.keys(seasonMap).filter((key) => {
    return normalizeSeasonKey(key) === normalizedNameKey;
  });

  return [...new Set([...directIds, ...matchingSeasonKeys])];
}

function getDecadeWidePlayerProfile(name, era) {
  const matchingPlayers = PLAYERS.filter((player) => player.era === era && normalizePlayerName(player.name) === normalizePlayerName(name));
  if (!matchingPlayers.length) return null;

  const numericTotals = {};
  const numericCounts = {};
  const positions = new Set();
  const tags = new Set();

  for (const player of matchingPlayers) {
    for (const position of player.positions ?? []) positions.add(position);
    for (const tag of player.tags ?? []) tags.add(tag);

    for (const [field, value] of Object.entries(player)) {
      if (typeof value !== 'number') continue;
      numericTotals[field] = (numericTotals[field] ?? 0) + value;
      numericCounts[field] = (numericCounts[field] ?? 0) + 1;
    }
  }

  const profile = {
    ...matchingPlayers[0],
    positions: [...positions],
    tags: [...tags],
  };

  for (const [field, total] of Object.entries(numericTotals)) {
    profile[field] = total / (numericCounts[field] ?? 1);
  }

  return profile;
}

function getPeakSeasonProfile(player, assignedPos, simEra) {
  const cacheKey = `${player.id}|${player.era}|${assignedPos}|${simEra}`;
  if (peakSeasonProfileCache.has(cacheKey)) {
    return peakSeasonProfileCache.get(cacheKey);
  }

  const candidateIds = getSeasonKeysForPlayer(player);
  const eraSeasonMap = getPlayerSeasonMap(player.era);
  const impactContext = getImpactContextForEra(player.era);

  const allSeasons = candidateIds.flatMap((id) => eraSeasonMap[id] ?? []);
  const teamScopedSeasons = player.team
    ? allSeasons.filter((season) => season?.team === player.team)
    : allSeasons;
  const seasons = teamScopedSeasons.length ? teamScopedSeasons : allSeasons;

  if (!seasons.length) {
    const fallbackProfile = {
      ...player,
      seasonUsed: player.bestSeason || player.seasonUsed || null,
      peakSeasonMissing: true,
    };
    peakSeasonProfileCache.set(cacheKey, fallbackProfile);
    return fallbackProfile;
  }

  const isGoaliePlayer = player.positions.includes('G');
  if (isGoaliePlayer) {
    let bestGoalieProfile = null;
    let bestGoalieScore = -Infinity;
    let bestFallbackGoalieProfile = null;
    let bestFallbackGoalieScore = -Infinity;

    for (const season of seasons) {
      const gp = season.gp ?? 0;
      if (!gp) continue;

      const hasExplicitGoalieStats =
        typeof season.w === 'number' ||
        typeof season.sv_pct === 'number' ||
        typeof season.sv === 'number' ||
        typeof season.gaa === 'number' ||
        typeof season.so === 'number';

      // Some imported historical goalie rows store wins in "g" and shutouts in "pts".
      const inferredWins = typeof season.g === 'number' ? season.g : 0;
      const inferredShutouts = typeof season.pts === 'number' ? season.pts : 0;

      // Ignore placeholder goalie rows that only carry 0s and no goalie-specific fields.
      if (!hasExplicitGoalieStats && inferredWins === 0 && inferredShutouts === 0) {
        continue;
      }

      const wins = hasExplicitGoalieStats ? (season.w ?? inferredWins) : inferredWins;
      const gaa = hasExplicitGoalieStats
        ? (season.gaa ?? player.gaa)
        : (typeof season.a === 'number' && season.a > 0 ? season.a / 10 : player.gaa);
      const sv = hasExplicitGoalieStats
        ? (season.sv_pct ?? season.sv ?? player.sv)
        : player.sv;
      const shutouts = hasExplicitGoalieStats ? (season.so ?? inferredShutouts) : inferredShutouts;

      const seasonProfile = {
        ...player,
        sv,
        gaa,
        w: wins,
        so: shutouts,
        bestSeason: season.season,
        seasonUsed: season.season,
        peakSampleGp: gp,
        peakSeasonStats: {
          gp,
          w: wins,
          gaa,
          sv,
          so: shutouts,
        },
      };

      const seasonRating = ratePlayer(seasonProfile, assignedPos, simEra);
      const scheduledGames = getScheduledGamesForSeason(season.season);
      const minQualifiedGp = Math.ceil(scheduledGames * 0.35);
      const leagueMaxGoalieGp = impactContext.maxGoalieGpBySeason.get(season.season) ?? scheduledGames;
      const workloadModifier = clampValue(gp / Math.max(leagueMaxGoalieGp, 1), 0.05, 1);
      const rankingScore = seasonRating.overall * workloadModifier;

      if (rankingScore > bestFallbackGoalieScore) {
        bestFallbackGoalieScore = rankingScore;
        bestFallbackGoalieProfile = seasonProfile;
      }

      if (gp < minQualifiedGp) {
        continue;
      }

      if (rankingScore > bestGoalieScore) {
        bestGoalieScore = rankingScore;
        bestGoalieProfile = seasonProfile;
      }
    }

    const resolvedGoalieProfile = bestGoalieProfile ?? bestFallbackGoalieProfile ?? {
      ...player,
      seasonUsed: player.bestSeason || player.seasonUsed || null,
      peakSeasonMissing: true,
    };
    peakSeasonProfileCache.set(cacheKey, resolvedGoalieProfile);
    return resolvedGoalieProfile;
  }

  const seasonByYear = new Map();
  for (const season of seasons) {
    const key = season.season;
    if (!seasonByYear.has(key)) {
      seasonByYear.set(key, {
        season: season.season,
        team: season.team ?? null,
        teamGp: {},
        gp: 0,
        g: 0,
        a: 0,
        pts: 0,
        pm: 0,
        w: 0,
        gaaWeighted: 0,
        svWeighted: 0,
        so: 0,
        hasGoalieStats: false,
      });
    }
    const entry = seasonByYear.get(key);
    if (season.team) {
      entry.teamGp[season.team] = (entry.teamGp[season.team] ?? 0) + (season.gp ?? 0);
      const dominantTeam = Object.entries(entry.teamGp).sort((a, b) => b[1] - a[1])[0]?.[0];
      entry.team = dominantTeam ?? entry.team;
    }
    entry.gp += season.gp ?? 0;
    entry.g += season.g ?? 0;
    entry.a += season.a ?? 0;
    entry.pts += season.pts ?? ((season.g ?? 0) + (season.a ?? 0));
    entry.pm += season.pm ?? 0;
    if (typeof season.w === 'number' || typeof season.sv_pct === 'number' || typeof season.gaa === 'number' || typeof season.so === 'number') {
      entry.hasGoalieStats = true;
      entry.w += season.w ?? 0;
      entry.so += season.so ?? 0;
      entry.gaaWeighted += (season.gaa ?? 0) * (season.gp ?? 0);
      entry.svWeighted += (season.sv_pct ?? 0) * (season.gp ?? 0);
    }
  }

  let bestProfile = null;
  let bestScore = -Infinity;

  for (const season of seasonByYear.values()) {
    if (!season.gp) continue;
    const isGoalieSeason = player.positions.includes('G') && season.hasGoalieStats;
    const seasonProfile = isGoalieSeason
      ? {
        ...player,
        sv: season.svWeighted / Math.max(season.gp, 1),
        gaa: season.gaaWeighted / Math.max(season.gp, 1),
        w: season.w,
        bestSeason: season.season,
        seasonUsed: season.season,
        peakSampleGp: season.gp,
        peakSeasonStats: {
          gp: season.gp,
          w: season.w,
          gaa: season.gaaWeighted / Math.max(season.gp, 1),
          sv: season.svWeighted / Math.max(season.gp, 1),
          so: season.so,
        },
      }
      : {
        ...player,
        gpg: season.g / season.gp,
        apg: season.a / season.gp,
        ppg: season.pts / season.gp,
        pm: season.pm / season.gp,
        bestSeason: season.season,
        seasonUsed: season.season,
        peakSampleGp: season.gp,
        peakSeasonStats: {
          gp: season.gp,
          g: season.g,
          a: season.a,
          pts: season.pts,
          pm: season.pm,
        },
      };

    const seasonRating = ratePlayer(seasonProfile, assignedPos, simEra);
    const seasonTeamKey = `${season.season}|${season.team ?? ''}`;
    const teamGoals = impactContext.teamGoalsBySeasonTeam.get(seasonTeamKey) ?? 0;
    const estimatedTeamPoints = teamGoals * 2.7;
    const pointsForImpact = season.pts;
    const isDefenseman = player.positions.some((pos) => ['LD', 'RD'].includes(pos));
    const adjustedPoints = isDefenseman ? pointsForImpact * 1.4 : pointsForImpact;
    const offensiveShare = estimatedTeamPoints > 0 ? (adjustedPoints / estimatedTeamPoints) : 0;
    const leagueAverageShare = impactContext.leagueAvgShareBySeason.get(season.season) ?? 0.1;

    let impactMultiplier = 1 + (offensiveShare - leagueAverageShare);
    impactMultiplier = clampValue(impactMultiplier, 0.8, 1.35);

    if (isDefenseman) {
      const teamDefensePmAverage = impactContext.teamAvgDefensePmBySeasonTeam.get(seasonTeamKey) ?? season.pm;
      const defenseDelta = season.pm - teamDefensePmAverage;
      const defenseImpactBonus = clampValue(defenseDelta / 35, -0.2, 0.2);
      impactMultiplier = clampValue(impactMultiplier + defenseImpactBonus, 0.75, 1.45);
    }

    const sampleFactor = 0.65 + 0.35 * Math.min(1, season.gp / 41);
    const rankingScore = seasonRating.overall * impactMultiplier * sampleFactor;

    if (rankingScore > bestScore) {
      bestScore = rankingScore;
      bestProfile = seasonProfile;
    }
  }

  const resolvedProfile = bestProfile ?? {
    ...player,
    seasonUsed: player.bestSeason || player.seasonUsed || null,
    peakSeasonMissing: true,
  };
  peakSeasonProfileCache.set(cacheKey, resolvedProfile);
  return resolvedProfile;
}

function getPlayerProfileForRatingMode(player, assignedPos, mode, simEra) {
  if (mode !== 'peak') return player;
  return getPeakSeasonProfile(player, assignedPos, simEra);
}

function formatPeakStats(profile) {
  const isGoalie = profile.positions.includes('G');
  const isDefenseman = !isGoalie && profile.positions.some((pos) => ['LD', 'RD'].includes(pos));
  const seasonStats = profile.peakSeasonStats;

  if (isGoalie) {
    const gp = seasonStats?.gp ?? '--';
    const wins = seasonStats?.w ?? profile.w ?? '--';
    const gaa = seasonStats?.gaa ?? profile.gaa;
    const sv = seasonStats?.sv ?? profile.sv;
    const shutouts = seasonStats?.so ?? '--';
    const gaaText = typeof gaa === 'number' ? gaa.toFixed(2) : '--';
    const svText = typeof sv === 'number' ? sv.toFixed(3).replace(/^0/, '') : '--';
    return `<span class="highlight">${gp} GP ${wins} W</span><br>${gaaText} GAA ${svText} SV ${shutouts} SHO`;
  }

  if (!seasonStats) {
    return `<span class="highlight">${profile.ppg.toFixed(2)} P/G</span><br>${profile.gpg.toFixed(2)}G ${profile.apg.toFixed(2)}A`;
  }

  const plusMinus = typeof seasonStats.pm === 'number'
    ? `${seasonStats.pm >= 0 ? '+' : ''}${seasonStats.pm}`
    : '--';

  if (isDefenseman) {
    return `<span class="highlight">${seasonStats.g}G ${seasonStats.a}A ${seasonStats.pts}PTS</span><br>${seasonStats.gp} GP ${plusMinus} +/-`;
  }

  return `<span class="highlight">${seasonStats.g}G ${seasonStats.a}A ${seasonStats.pts}PTS</span><br>${seasonStats.gp} GP`;
}

function getMergedPlayersForSpin(teamId, era) {
  const pool = getPlayersForSpin(teamId, era);
  if (!pool.length) return [];

  const mergedByName = new Map();

  for (const player of pool) {
    const key = `${teamId}|${era}|${normalizePlayerName(player.name)}`;
    const existing = mergedByName.get(key);

    if (!existing) {
      const decadeProfile = getDecadeWidePlayerProfile(player.name, era) ?? player;

      mergedByName.set(key, {
        player: {
          ...decadeProfile,
          id: `${player.id}__${teamId}__${era}`,
          positions: [...new Set(player.positions ?? [])],
          tags: [...new Set([...(player.tags ?? []), ...(decadeProfile.tags ?? [])])],
          team: player.team,
          era: player.era,
        },
      });
      continue;
    }

    existing.player.positions = [...new Set([...(existing.player.positions ?? []), ...(player.positions ?? [])])];
    existing.player.tags = [...new Set([...(existing.player.tags ?? []), ...(player.tags ?? [])])];
  }

  return [...mergedByName.values()].map((entry) => entry.player);
}

function renderSpinPhase() {
  const sr = state.spinResult;
  const mergedPoolCount = sr ? getMergedPlayersForSpin(sr.team.id, sr.era).length : 0;
  return `
    <div class="spin-card">
      <div class="spin-wheel ${sr ? '' : ''}" id="spinWheel">🏒</div>
      <div class="spin-result" id="spinResultText">
        ${sr ? `${getTeamName(sr.team.id, sr.era)} · ${sr.era}` : 'Spin for Team & Era'}
      </div>
      <div class="spin-sub" id="spinSubText">
        ${sr ? `${mergedPoolCount} players available` : 'Tap spin to draft your pool'}
      </div>
      <button class="btn btn-primary btn-block" style="margin-top:1rem" id="spinBtn">
        ${sr ? 'View Players' : 'Spin'}
      </button>
      ${renderRespinControls(sr)}
    </div>
  `;
}

function renderPickPhase(openPos) {
  const sr = state.spinResult;
  const pool = getMergedPlayersForSpin(sr.team.id, sr.era);
  const visible = filterPlayers(pool, openPos);

  return `
    <div class="spin-card" style="padding:0.75rem">
      <div class="spin-result" style="font-size:1.1rem">${getTeamName(sr.team.id, sr.era)} · ${sr.era}</div>
      <div class="spin-sub">${pool.length} team player${pool.length === 1 ? '' : 's'} available</div>
    </div>

    <input class="search-input" id="playerSearch" placeholder="Search players..." value="${state.searchQuery}" />

    <div class="filters">
      <button class="filter-btn ${state.filterPos === 'ALL' ? 'active' : ''}" data-filter="ALL">All</button>
      <button class="filter-btn ${state.filterPos === 'F' ? 'active' : ''}" data-filter="F">Forwards</button>
      <button class="filter-btn ${state.filterPos === 'D' ? 'active' : ''}" data-filter="D">Defense</button>
      <button class="filter-btn ${state.filterPos === 'G' ? 'active' : ''}" data-filter="G">Goalies</button>
    </div>

    ${renderRespinControls(sr)}

    <div class="player-list">
      ${visible.length === 0 ? '<div style="text-align:center;color:var(--muted);padding:1rem">No players match the current filter or search</div>' : ''}
      ${visible.map((p) => renderPlayerCard(p, openPos)).join('')}
    </div>

    ${state.selectedPlayer ? `
      <div class="section-title">Assign Position</div>
      <div class="position-picker" id="posPicker">
        ${openPos.map((pos) => {
          const canPlay = state.selectedPlayer.positions.includes(pos) ||
            state.selectedPlayer.tags?.includes('FLEX') ||
            (pos === 'G' && state.selectedPlayer.positions.includes('G'));
          const isSelected = state.selectedPosition === pos;
          return `<button class="pos-btn ${canPlay ? 'available' : ''} ${isSelected ? 'selected' : ''}" data-pos="${pos}" ${!canPlay ? 'disabled style="opacity:0.3"' : ''}>${pos}</button>`;
        }).join('')}
      </div>
      <button class="btn btn-primary btn-block" id="confirmPickBtn" ${!state.selectedPosition ? 'disabled' : ''}>
        Draft ${state.selectedPlayer.name}
      </button>
    ` : ''}
  `;
}

function renderPlayerCard(player, openPos) {
  const isG = player.positions.includes('G');
  const eligible = isPlayerEligible(player, openPos);
  const selected = state.selectedPlayer?.id === player.id;
  const assignedPos = openPos.find((pos) => player.positions.includes(pos)) || player.positions[0] || 'C';
  const profile = getPlayerProfileForRatingMode(player, assignedPos, state.ratingMode, state.simEra || '60s');
  const preview = ratePlayer(profile, assignedPos, state.simEra || '60s');
  const stats = state.showStats
    ? state.ratingMode === 'peak'
      ? formatPeakStats(profile)
      : isG
        ? `<span class="highlight">${(Number(profile.sv ?? profile.ppg ?? 0) * 100).toFixed(1)}% SV</span><br>${Number(profile.gaa ?? profile.apg ?? 0).toFixed(2)} GAA`
        : `<span class="highlight">${profile.ppg.toFixed(2)} P/G</span><br>${profile.gpg.toFixed(2)}G ${profile.apg.toFixed(2)}A`
    : '???';
  const archetypeLabel = preview.archetype ? `<div class="player-season">${preview.archetype}</div>` : '';
  const rating = state.showRatings
    ? `<div class="player-rating">${getPlayerPreviewRating(player, openPos, state.ratingMode)}</div>`
    : '';
  const seasonLabel = state.showRatings && state.ratingMode === 'peak' ? `<div class="player-season">${getPeakSeasonLabel(profile)}</div>` : '';

  return `
    <div class="player-card ${selected ? 'selected' : ''} ${eligible ? '' : 'disabled'}" data-player="${player.id}" data-eligible="${eligible}">
      <div class="player-info">
        <div class="pname">${player.name}</div>
        <div class="pmeta">${player.positions.join('/')}</div>
        ${state.showRatings ? archetypeLabel : ''}
      </div>
      <div class="player-stats">${stats}${rating}${seasonLabel}</div>
    </div>
  `;
}

function getRatingModeLabel(mode) {
  return mode === 'peak' ? 'Peak' : 'Decade';
}

function getPlayerPreviewRating(player, openPos, mode) {
  const assignedPos = openPos.find((pos) => player.positions.includes(pos)) || player.positions[0] || 'C';
  const profile = getPlayerProfileForRatingMode(player, assignedPos, mode, state.simEra || '60s');
  const preview = ratePlayer(profile, assignedPos, state.simEra || '60s');
  return Math.min(99, Math.max(60, Math.round(preview.overall)));
}

function getPeakSeasonLabel(profile) {
  if (profile.bestSeason) return `Season used: ${profile.bestSeason}`;
  if (profile.seasonUsed) return `Season used: ${profile.seasonUsed}`;
  if (profile.peakSeasonMissing) return 'Season data unavailable';
  return 'Season data unavailable';
}

function filterPlayers(pool, openPos) {
  let list = pool.slice();

  if (state.filterPos === 'F') {
    list = list.filter((p) => p.positions.some((pos) => ['C', 'LW', 'RW'].includes(pos)));
  } else if (state.filterPos === 'D') {
    list = list.filter((p) => p.positions.some((pos) => ['LD', 'RD'].includes(pos)));
  } else if (state.filterPos === 'G') {
    list = list.filter((p) => p.positions.includes('G'));
  }

  if (state.searchQuery) {
    const q = state.searchQuery.toLowerCase();
    list = list.filter((p) => p.name.toLowerCase().includes(q));
  }

  return list.sort((a, b) => (b.ppg ?? b.sv ?? 0) - (a.ppg ?? a.sv ?? 0));
}

function isPlayerEligible(player, openPos) {
  return player.positions.some((pos) => openPos.includes(pos)) || player.tags?.includes('FLEX');
}

function bindDraftEvents(openPos) {
  const spinBtn = document.getElementById('spinBtn');
  if (spinBtn) {
    spinBtn.addEventListener('click', () => {
      if (!state.spinResult) {
        doSpin();
      } else {
        state.spinUsed = true;
        render();
      }
    });
  }

  const respinEraBtn = document.getElementById('respinEraBtn');
  if (respinEraBtn) {
    respinEraBtn.addEventListener('click', () => {
      if (!state.respinUsed) {
        state.respinUsed = true;
        doRespinEra();
      }
    });
  }

  const respinTeamBtn = document.getElementById('respinTeamBtn');
  if (respinTeamBtn) {
    respinTeamBtn.addEventListener('click', () => {
      if (!state.respinUsed) {
        state.respinUsed = true;
        doRespinTeam();
      }
    });
  }

  document.querySelectorAll('.player-card').forEach((card) => {
    card.addEventListener('click', () => {
      if (card.dataset.eligible !== 'true') return;
      const id = card.dataset.player;
      const pool = state.spinResult ? getMergedPlayersForSpin(state.spinResult.team.id, state.spinResult.era) : [];
      state.selectedPlayer = pool.find((p) => p.id === id) ?? null;
      state.selectedPosition = null;
      render();
    });
  });

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filterPos = btn.dataset.filter;
      render();
    });
  });

  const search = document.getElementById('playerSearch');
  if (search) {
    search.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      render();
    });
  }

  document.querySelectorAll('.pos-btn.available').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedPosition = btn.dataset.pos;
      render();
    });
  });

  const confirm = document.getElementById('confirmPickBtn');
  if (confirm) {
    confirm.addEventListener('click', confirmPick);
  }
}

function doSpin() {
  const wheel = document.getElementById('spinWheel');
  const resultText = document.getElementById('spinResultText');
  const subText = document.getElementById('spinSubText');
  if (wheel) wheel.classList.add('spinning');

  let ticks = 0;
  const interval = setInterval(() => {
    const spin = getRandomSpin();
    if (resultText) resultText.textContent = `${spin.team.name} · ${spin.era}`;
    ticks++;
    if (ticks > 12) {
      clearInterval(interval);
      if (wheel) wheel.classList.remove('spinning');
      const finalSpin = getRandomSpin();
      const pool = getMergedPlayersForSpin(finalSpin.team.id, finalSpin.era);
      if (pool.length === 0) {
        doSpin();
        return;
      }
      state.spinResult = finalSpin;
      render();
    }
  }, 80);
}

function getRandomEraExcept(currentEra, teamId) {
  const availableEras = ERAS.filter((era) => era !== currentEra && getMergedPlayersForSpin(teamId, era).length > 0);
  return availableEras.length ? availableEras[Math.floor(Math.random() * availableEras.length)] : currentEra;
}

function getRandomTeamExcept(currentTeamId, era) {
  const availableTeams = getTeamsForEra(era).filter((team) => team.id !== currentTeamId && getMergedPlayersForSpin(team.id, era).length > 0);
  return availableTeams.length ? availableTeams[Math.floor(Math.random() * availableTeams.length)] : getTeamsForEra(era).find((team) => team.id === currentTeamId) ?? getTeamsForEra(era)[0];
}

function doRespinEra() {
  if (!state.spinResult) return;
  const team = state.spinResult.team;
  const era = getRandomEraExcept(state.spinResult.era, team.id);
  state.spinResult = { team, era };
  render();
}

function doRespinTeam() {
  if (!state.spinResult) return;
  const era = state.spinResult.era;
  const team = getRandomTeamExcept(state.spinResult.team.id, era);
  state.spinResult = { team, era };
  render();
}

function confirmPick() {
  if (!state.selectedPlayer || !state.selectedPosition) return;

  state.roster.push({
    player: state.selectedPlayer,
    position: state.selectedPosition,
  });

  state.draftRound++;
  state.spinResult = null;
  state.spinUsed = false;
  state.selectedPlayer = null;
  state.selectedPosition = null;
  state.searchQuery = '';
  state.filterPos = 'ALL';

  if (state.draftRound >= 6) {
    state.screen = 'lineup';
  }
  render();
}

function renderLineup() {
  const el = document.getElementById('lineupScreen');
  if (!el) return;

  const covered = getCoveredEras();
  const missingEras = REQUIRED_ERAS.filter((e) => !covered.has(e));
  const canSim = missingEras.length === 0;
  const rating = rateTeam(state.roster, state.simEra);

  el.innerHTML = `
    <div class="section-title">Your Starting Six</div>

    <div class="roster-bar" style="grid-template-columns: repeat(2, 1fr)">
      ${state.roster.map((slot) => {
        const ratingDetail = ratePlayer(slot.player, slot.position, state.simEra);
        return `
        <div class="roster-slot filled">
          <div class="pos">${slot.position} · ${slot.player.era}</div>
          <div class="name">${slot.player.name}</div>
          <div class="era-tag">${getTeamName(slot.player.team, state.simEra)}</div>
          ${ratingDetail.archetype ? `<div class="era-tag">${ratingDetail.archetype}</div>` : ''}
        </div>
      `;
      }).join('')}
    </div>

    ${!canSim ? `
      <div style="text-align:center;color:var(--gold);font-size:0.8rem;margin-bottom:1rem">
        Missing eras: ${missingEras.join(', ')} — need one player from each required decade
      </div>
    ` : ''}

    <div class="team-rating">
      <div class="rating-score">${Math.round(rating.overall)}</div>
      <div class="rating-label">Team Rating · Sim Era: ${state.simEra}</div>
      <div class="stat-bars">
        ${renderStatBar('Offense', rating.offense, 0, 80)}
        ${renderStatBar('Defense', rating.defense, 0, 80)}
        ${rating.breakdown.ppg ? renderStatBar('Points/G', rating.breakdown.ppg, 0, 2) : ''}
        ${rating.breakdown.gpg ? renderStatBar('Goals/G', rating.breakdown.gpg, 0, 1) : ''}
        ${rating.breakdown.sv ? renderStatBar('Save %', rating.breakdown.sv * 100, 88, 94) : ''}
      </div>
    </div>

    <button class="btn btn-primary btn-block" id="startSimBtn" ${!canSim ? 'disabled' : ''}>
      Simulate 82-Game Season
    </button>
    <button class="btn btn-block" id="backToDraftBtn">Back to Draft</button>
  `;

  document.getElementById('startSimBtn')?.addEventListener('click', startSimulation);
  document.getElementById('backToDraftBtn')?.addEventListener('click', () => {
    state.screen = 'draft';
    render();
  });
}

function renderStatBar(label, value, min, max) {
  const pct = normalizeStat(value, min, max);
  const display = typeof value === 'number' ? (label.includes('%') ? value.toFixed(1) : value.toFixed(2)) : value;
  return `
    <div class="stat-row">
      <span class="label">${label}</span>
      <div class="bar-bg"><div class="bar-fill" style="width:${pct}%"></div></div>
      <span class="val">${display}</span>
    </div>
  `;
}

let simState = { wins: 0, losses: 0, results: [], done: false };

function renderSim() {
  const el = document.getElementById('simScreen');
  if (!el) return;

  const progress = simState.results.length / 82 * 100;

  el.innerHTML = `
    <div class="section-title">Season Simulation</div>
    <div class="season-progress">
      <div class="progress-bar">
        <div class="progress-fill" style="width:${progress}%"></div>
      </div>
      <div class="record-display">
        <span class="wins">${simState.wins}</span>-<span class="losses">${simState.losses}</span>
      </div>
      <div style="text-align:center;font-size:0.75rem;color:var(--muted)">
        Game ${simState.results.length} of 82
      </div>
    </div>
    <div class="game-log" id="gameLog">
      ${simState.results.slice().reverse().map((g) => `
        <div class="game-row ${g.won ? 'win' : 'loss'}">
          <span>Game ${g.game} vs ${g.opponent}</span>
          <span>${g.won ? 'W' : 'L'} ${g.score}</span>
        </div>
      `).join('')}
    </div>
    ${simState.done ? `<button class="btn btn-primary btn-block" id="viewResultsBtn">View Results</button>` : ''}
  `;

  document.getElementById('viewResultsBtn')?.addEventListener('click', () => {
    state.screen = 'results';
    render();
  });
}

async function startSimulation() {
  state.screen = 'sim';
  simState = { wins: 0, losses: 0, results: [], done: false };
  render();

  const result = await simulateSeason(state.roster, state.simEra, (progress) => {
    simState.wins = progress.wins;
    simState.losses = progress.losses;
    simState.results = progress.results;

    if (state.seasonReveal === 'instant') return;

    render();
    const log = document.getElementById('gameLog');
    if (log) log.scrollTop = 0;
  });

  simState = { ...result, done: true, results: result.results };

  if (state.seasonReveal === 'instant') {
    state.screen = 'results';
    state.lastResult = result;
    render();
  } else {
    state.lastResult = result;
    render();
  }
}

function renderResults() {
  const el = document.getElementById('resultsScreen');
  if (!el) return;

  const r = state.lastResult;
  if (!r) return;
  const finalTeamRating = r.teamRating ?? rateTeam(state.roster, state.simEra);
  const resultGames = Array.isArray(r.results) ? r.results : [];

  const pct = (r.wins / 82 * 100).toFixed(1);
  let title, sub;
  if (r.perfect) {
    title = '82-0!!!';
    sub = 'Perfect season. Legendary.';
  } else if (r.wins >= 60) {
    title = `${r.wins}-${r.losses}`;
    sub = 'Presidents\' Trophy caliber season!';
  } else if (r.wins >= 45) {
    title = `${r.wins}-${r.losses}`;
    sub = 'Solid playoff team.';
  } else {
    title = `${r.wins}-${r.losses}`;
    sub = 'Missed the playoffs. Draft again!';
  }

  el.innerHTML = `
    <div class="results-hero ${r.perfect ? 'perfect' : ''}">
      <div class="hero-title">${title}</div>
      <div class="hero-sub">${sub}</div>
      <div style="margin-top:0.5rem;font-size:0.85rem;color:var(--muted)">${pct}% win rate · Rating ${Math.round(finalTeamRating.overall)}</div>
    </div>

    <div class="team-rating">
      <div class="rating-label">Final Team Breakdown</div>
      <div class="stat-bars">
        ${renderStatBar('Offense', finalTeamRating.offense, 0, 80)}
        ${renderStatBar('Defense', finalTeamRating.defense, 0, 80)}
      </div>
    </div>

    <div class="game-log" style="max-height:160px">
      ${resultGames.filter((g) => !g.won).map((g) => `
        <div class="game-row loss">L Game ${g.game} vs ${g.opponent} (${g.score})</div>
      `).join('') || '<div style="text-align:center;color:var(--win);padding:0.5rem">Undefeated — no losses!</div>'}
    </div>

    <button class="btn btn-primary btn-block" id="playAgainBtn">Draft Again</button>
    <button class="btn btn-block" id="homeBtn">Main Menu</button>
  `;

  document.getElementById('playAgainBtn')?.addEventListener('click', () => startDraft(state.simEra));
  document.getElementById('homeBtn')?.addEventListener('click', () => {
    state.screen = 'home';
    state.lastResult = null;
    render();
  });
}

function bindGlobalEvents() {
  if (globalEventsBound) return;

  document.getElementById('howToPlayBtn')?.addEventListener('click', () => {
    document.getElementById('howToModal').classList.add('open');
  });
  document.getElementById('closeModal')?.addEventListener('click', () => {
    document.getElementById('howToModal').classList.remove('open');
  });
  document.getElementById('howToModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'howToModal') {
      document.getElementById('howToModal').classList.remove('open');
    }
  });

  globalEventsBound = true;
}

render();
