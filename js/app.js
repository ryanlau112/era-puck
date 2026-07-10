import {
  ERAS,
  POSITIONS,
  POSITION_LABELS,
  PLAYERS,
  getTeamName,
  getPlayersForSpin,
  getRandomSpin,
} from './data.js';
import { ratePlayer, rateTeam, normalizeStat } from './ratings.js';
import { simulateSeason } from './simulation.js';

const REQUIRED_ERAS = ['60s', '70s', '80s', '90s', '2000s', '2010s'];

const ERA_INFO = {
  '60s': {
    years: '1960-1970',
    subtitle: 'THE ORIGINAL SIX',
    description: 'Lower scoring, bruising hockey. Only six teams. Grinders and two-way players dominated. High defensive intensity, low pacing.',
  },
  '70s': {
    years: '1970-1980',
    subtitle: 'EXPANSION ERA',
    description: 'Post-expansion chaos. Scoring rises. The WHA threat pushes player salaries up. Emphasis on toughness and blue-collar play.',
  },
  '80s': {
    years: '1980-1990',
    subtitle: 'GRETZKY\'S DOMINANCE',
    description: 'Wide-open hockey. Slap shot reigns. Neutral zone traps begin to emerge. Regional dynasties compete for Cup.',
  },
  '90s': {
    years: '1990-2000',
    subtitle: 'TRAP ERA',
    description: 'Neutral zone trap suffocates scoring. Defense rules. Lockout shortens 1994-95 season. Fighting still common.',
  },
  '2000s': {
    years: '2000-2010',
    subtitle: 'MODERN ERA BEGINS',
    description: 'Post-lockout rules increase scoring. Hitting remains intense. Skill players flourish. European influence grows.',
  },
  '2010s': {
    years: '2010-2020',
    subtitle: 'THE ANALYTICS REVOLUTION', // Changed from THREE-POINT LINE HOCKEY
    description: 'Pace and transition play maximized. Advanced analytics change how teams are built. Depth matters more than ever. Speed over physical size.',
  },
  '2020s': {
    years: '2020-PRESENT',
    subtitle: 'MODERN SPEED PEAK',
    description: 'Elite transition game and highly creative, high-scoring offense. Mobile, puck-moving defensemen are vital. Heavy, slow-footed enforcers and stay-at-home defensemen struggle to keep up here.',
  },
};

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
    <div class="version">v1.0.0</div>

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
    ['Special Tags', '<strong>OFF_ANCHOR</strong> boosts scoring. <strong>DEF_ANCHOR</strong> boosts defense. <strong>TIMELESS</strong> and <strong>CHAMPION</strong> get extra boosts.'],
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

function renderSpinPhase() {
  const sr = state.spinResult;
  return `
    <div class="spin-card">
      <div class="spin-wheel ${sr ? '' : ''}" id="spinWheel">🏒</div>
      <div class="spin-result" id="spinResultText">
        ${sr ? `${getTeamName(sr.team.id, sr.era)} · ${sr.era}` : 'Spin for Team & Era'}
      </div>
      <div class="spin-sub" id="spinSubText">
        ${sr ? `${getPlayersForSpin(sr.team.id, sr.era).length} players available` : 'Tap spin to draft your pool'}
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
  const pool = getPlayersForSpin(sr.team.id, sr.era);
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
  const stats = state.showStats
    ? isG
      ? `<span class="highlight">${(player.sv * 100).toFixed(1)}% SV</span><br>${player.gaa} GAA`
      : `<span class="highlight">${player.ppg} P/G</span><br>${player.gpg}G ${player.apg}A`
    : '???';
  const tags = (player.tags ?? []).slice(0, 2).join(' · ');
  const rating = state.showRatings
    ? `<div class="player-rating">${getPlayerPreviewRating(player, openPos, state.ratingMode)}</div>`
    : '';
  const seasonLabel = state.showRatings && state.ratingMode === 'peak' ? `<div class="player-season">${getPeakSeasonLabel(player)}</div>` : '';

  return `
    <div class="player-card ${selected ? 'selected' : ''} ${eligible ? '' : 'disabled'}" data-player="${player.id}" data-eligible="${eligible}">
      <div class="player-info">
        <div class="pname">${player.name}</div>
        <div class="pmeta">${player.positions.join('/')} ${tags ? '· ' + tags : ''}</div>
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
  const preview = ratePlayer(player, assignedPos, state.simEra || '60s');
  const decadeAvg = Math.min(99, Math.max(60, Math.round(preview.overall)));
  if (mode === 'peak') {
    const boost = (player.tags?.includes('TIMELESS') ? 3 : 0) + (player.tags?.includes('OFF_ANCHOR') || player.tags?.includes('DEF_ANCHOR') ? 2 : 0);
    return Math.min(99, decadeAvg + 4 + boost);
  }
  return decadeAvg;
}

function getPeakSeasonLabel(player) {
  if (player.bestSeason) return `Season used: ${player.bestSeason}`;
  if (player.seasonUsed) return `Season used: ${player.seasonUsed}`;
  return 'Season used: Best season proxy';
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
      state.selectedPlayer = PLAYERS.find((p) => p.id === id);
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
      const pool = getPlayersForSpin(finalSpin.team.id, finalSpin.era);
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
  const availableEras = ERAS.filter((era) => era !== currentEra && getPlayersForSpin(teamId, era).length > 0);
  return availableEras.length ? availableEras[Math.floor(Math.random() * availableEras.length)] : currentEra;
}

function getRandomTeamExcept(currentTeamId, era) {
  const availableTeams = getTeamsForEra(era).filter((team) => team.id !== currentTeamId && getPlayersForSpin(team.id, era).length > 0);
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
      ${state.roster.map((slot) => `
        <div class="roster-slot filled">
          <div class="pos">${slot.position} · ${slot.player.era}</div>
          <div class="name">${slot.player.name}</div>
          <div class="era-tag">${getTeamName(slot.player.team, state.simEra)}</div>
        </div>
      `).join('')}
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
      <div style="margin-top:0.5rem;font-size:0.85rem;color:var(--muted)">${pct}% win rate · Rating ${Math.round(r.teamRating.overall)}</div>
    </div>

    <div class="team-rating">
      <div class="rating-label">Final Team Breakdown</div>
      <div class="stat-bars">
        ${renderStatBar('Offense', r.teamRating.offense, 0, 80)}
        ${renderStatBar('Defense', r.teamRating.defense, 0, 80)}
      </div>
    </div>

    <div class="game-log" style="max-height:160px">
      ${r.results.filter((g) => !g.won).map((g) => `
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
