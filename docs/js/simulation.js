import { rateTeam } from './ratings.js';

const OPPONENT_TIERS = [
  { name: 'Weak', off: 35, def: 30 },
  { name: 'Below Avg', off: 42, def: 38 },
  { name: 'Average', off: 50, def: 48 },
  { name: 'Good', off: 58, def: 55 },
  { name: 'Strong', off: 65, def: 62 },
  { name: 'Elite', off: 72, def: 70 },
  { name: 'Dynasty', off: 80, def: 78 },
];

const NHL_TEAMS = [
  'Avalanche', 'Blackhawks', 'Blue Jackets', 'Blues', 'Bruins', 'Canadiens',
  'Canucks', 'Capitals', 'Coyotes', 'Devils', 'Ducks', 'Flames', 'Flyers',
  'Golden Knights', 'Hurricanes', 'Islanders', 'Jets', 'Kings', 'Kraken',
  'Lightning', 'Maple Leafs', 'Oilers', 'Panthers', 'Penguins', 'Predators',
  'Rangers', 'Red Wings', 'Sabres', 'Senators', 'Sharks', 'Stars', 'Wild',
];

function getSchedule() {
  const games = [];
  for (let i = 0; i < 82; i++) {
    const tierIndex = Math.min(OPPONENT_TIERS.length - 1, Math.floor(i / 12) + Math.floor(Math.random() * 2));
    const tier = OPPONENT_TIERS[tierIndex];
    const variance = (Math.random() - 0.5) * 12;
    games.push({
      game: i + 1,
      opponent: NHL_TEAMS[i % NHL_TEAMS.length],
      oppOff: tier.off + variance,
      oppDef: tier.def + variance,
      tier: tier.name,
    });
  }
  return games;
}

function simulateGame(teamRating, opponent) {
  const offEdge = teamRating.offense - opponent.oppDef;
  const defEdge = teamRating.defense - opponent.oppOff;

  const baseWinProb = 0.5 + (offEdge * 0.008) + (defEdge * 0.006);
  const overallBoost = (teamRating.overall - 50) * 0.004;
  let winProb = baseWinProb + overallBoost;

  winProb = Math.max(0.08, Math.min(0.95, winProb));

  const roll = Math.random();
  const won = roll < winProb;

  const teamGoals = won
    ? 3 + Math.floor(Math.random() * 3) + Math.floor(teamRating.offense / 30)
    : 1 + Math.floor(Math.random() * 2) + Math.floor(teamRating.offense / 50);

  const oppGoals = won
    ? Math.floor(Math.random() * teamGoals)
    : teamGoals + 1 + Math.floor(Math.random() * 2);

  return {
    won,
    score: `${teamGoals}-${oppGoals}`,
    winProb,
  };
}

export async function simulateSeason(roster, simEra, onProgress) {
  const teamRating = rateTeam(roster, simEra);
  const schedule = getSchedule();
  const results = [];
  let wins = 0;
  let losses = 0;

  for (const game of schedule) {
    const result = simulateGame(teamRating, game);
    if (result.won) wins++;
    else losses++;

    results.push({
      ...game,
      ...result,
      record: `${wins}-${losses}`,
    });

    if (onProgress) {
      onProgress({ wins, losses, results, game: game.game, total: 82 });
      await new Promise((r) => setTimeout(r, 35));
    }
  }

  return {
    wins,
    losses,
    record: `${wins}-${losses}`,
    results,
    teamRating,
    perfect: wins === 82,
  };
}

export function quickSimulate(roster, simEra) {
  const teamRating = rateTeam(roster, simEra);
  const schedule = getSchedule();
  let wins = 0;
  const results = schedule.map((game) => {
    const result = simulateGame(teamRating, game);
    if (result.won) wins++;
    return { ...game, ...result, record: '' };
  });
  return { wins, losses: 82 - wins, results, teamRating, perfect: wins === 82 };
}
