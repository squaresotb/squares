// Games with their ids at both sources. ESPN ids: event, home team, away team. BALLDONTLIE ids: game, home team,
// away team. Kickoff is UTC.
export const games = {
  // Christmas 2025, finished: the test board.
  'xmas25-dal-wsh': { espn: [401772710, 28, 6], bdl: [424185, 21, 19], kickoff: '2025-12-25T18:00:00Z' },
  'xmas25-det-min': { espn: [401772711, 16, 8], bdl: [424186, 23, 25], kickoff: '2025-12-25T21:30:00Z' },
  'xmas25-den-kc': { espn: [401772622, 12, 7], bdl: [424187, 14, 15], kickoff: '2025-12-26T01:15:00Z' },
  // An overtime game: 2025 week 2, NYG @ DAL, 40-37 in OT.
  'ot25-nyg-dal': { espn: [401772834, 6, 19], bdl: [423963, 19, 20], kickoff: '2025-09-14T17:00:00Z' },
  // Christmas 2026: the first real board.
  'xmas26-hou-phi': { espn: [401873140, 21, 34], bdl: [1392440, 18, 10], kickoff: '2026-12-25T01:15:00Z' },
  'xmas26-gb-chi': { espn: [401873141, 3, 9], bdl: [1392441, 24, 22], kickoff: '2026-12-25T18:00:00Z' },
  'xmas26-buf-den': { espn: [401873142, 7, 2], bdl: [1392442, 15, 3], kickoff: '2026-12-25T21:30:00Z' },
  'xmas26-lar-sea': { espn: [401873143, 26, 14], bdl: [1392443, 31, 32], kickoff: '2026-12-26T01:15:00Z' },
}
