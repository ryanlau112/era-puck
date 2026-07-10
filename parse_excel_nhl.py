"""
Read NHL data from HOLY NHL DATA.xlsx and filter to notable players by volume.
Aggregates stats across all seasons, outputs JavaScript player objects.
"""

import openpyxl
from collections import defaultdict
import os

TEAM_MAP = {
    'MTL': 'mtl', 'BOS': 'bos', 'NYR': 'nyr', 'DET': 'det', 'TOR': 'tor', 'CHI': 'chi',
    'EDM': 'edm', 'LAK': 'lak', 'VAN': 'van', 'PHI': 'phi', 'EAS': 'eas', 'PIT': 'pit',
    'CAR': 'car', 'FLA': 'fla', 'WAS': 'was', 'NYI': 'nyi', 'NJD': 'njd', 'BUF': 'buf',
    'OTT': 'ott', 'DAL': 'dal', 'STL': 'stl', 'SJS': 'sjs', 'ANA': 'ana', 'NSH': 'nsh',
    'CGY': 'cgy', 'MIN': 'min', 'COL': 'col', 'ARI': 'ari', 'SEA': 'sea'
}

POS_MAP = {
    'C': ['C'], 'LW': ['LW'], 'RW': ['RW'], 'D': ['LD', 'RD'], 'LD': ['LD'], 'RD': ['RD'], 'G': ['G']
}

def sanitize_id(name):
    """Convert player name to ID format: 'Wayne Gretzky' -> 'waynegretzky'"""
    return name.lower().replace(' ', '').replace("'", "").replace(".", "")

def parse_excel_nhl(filepath, era='60s'):
    """
    Load Excel file with multiple sheets (one per season).
    Aggregate stats across all sheets for each player.
    Also store individual season data.
    Filter by volume (total games, total points across decade).
    """
    workbook = openpyxl.load_workbook(filepath, data_only=True)
    
    players_agg = {}  # key: (name, team, pos), value: {gp, g, a, pts, pm, ...}
    players_seasons = {}  # key: player_id, value: list of {season, gp, g, a, pts, pm, team}
    
    # Iterate through all sheets in the workbook
    print(f"Found {len(workbook.sheetnames)} sheets: {', '.join(workbook.sheetnames)}\n")
    
    for sheet_name in workbook.sheetnames:
        sheet = workbook[sheet_name]
        print(f"Reading sheet: {sheet_name}")
        
        for row_idx, row in enumerate(sheet.iter_rows(values_only=True), start=1):
            # Skip header rows (identified by "Rk", "Player", etc.)
            if row_idx == 1:
                continue
            if row[0] and str(row[0]).startswith('Rk'):
                continue
            if row[1] and str(row[1]) == 'Player':
                continue
            if row[1] and str(row[1]) == 'League Average':
                continue
            
            try:
                # Column mapping: Rk(0), Player(1), Age(2), Team(3), Pos(4), GP(5), G(6), A(7), PTS(8), +/-(9), PIM(10)
                name = str(row[1]).strip() if row[1] else None
                team_abbr = str(row[3]).strip() if row[3] else None
                pos = str(row[4]).strip() if row[4] else None
                
                if not name or name == 'Player' or not team_abbr or not pos:
                    continue
                
                gp = int(row[5]) if row[5] else 0
                g = int(row[6]) if row[6] else 0
                a = int(row[7]) if row[7] else 0
                pts = int(row[8]) if row[8] else 0
                pm = int(row[9]) if row[9] else 0
                
                # Map team
                if team_abbr not in TEAM_MAP:
                    continue
                
                team = TEAM_MAP[team_abbr]
                key = (name, team, pos)
                
                if key not in players_agg:
                    players_agg[key] = {'gp': 0, 'g': 0, 'a': 0, 'pts': 0, 'pm': 0}
                
                players_agg[key]['gp'] += gp
                players_agg[key]['g'] += g
                players_agg[key]['a'] += a
                players_agg[key]['pts'] += pts
                players_agg[key]['pm'] += pm
                
                # Also store individual season data
                player_id = sanitize_id(name) + era[0]
                if player_id not in players_seasons:
                    players_seasons[player_id] = []
                
                # Parse season from sheet name (e.g., "60-61" -> "1960-61")
                season_str = sheet_name
                if '-' in season_str:
                    parts = season_str.split('-')
                    year1 = f"19{parts[0]}"
                    year2 = f"19{parts[1]}"
                    season = f"{year1}-{year2}"
                else:
                    season = sheet_name
                
                players_seasons[player_id].append({
                    'season': season,
                    'gp': gp,
                    'g': g,
                    'a': a,
                    'pts': pts,
                    'pm': pm,
                    'team': team,
                    'pos': pos
                })
                
            except (ValueError, TypeError, IndexError) as e:
                # Skip rows with data conversion issues
                continue
    
    # Filter by volume (decade aggregate)
    filtered = []
    for (name, team, pos), stats in players_agg.items():
        gp = stats['gp']
        pts = stats['pts']
        
        # Volume-based filtering (decade totals across all 9 seasons)
        if pos == 'G':
            # Goalie: meaningful games across decade
            if gp > 100:  # roughly 11+ games per season average
                filtered.append({
                    'name': name,
                    'team': team,
                    'pos': pos,
                    'gp': gp,
                    'pts': pts,
                    'g': stats['g'],
                    'a': stats['a'],
                    'pm': stats['pm']
                })
        elif pos == 'D':
            # Defenseman: solid games and points across decade
            if gp > 200 and pts > 100:  # 22+ GP/season, 11+ PTS/season
                filtered.append({
                    'name': name,
                    'team': team,
                    'pos': pos,
                    'gp': gp,
                    'pts': pts,
                    'g': stats['g'],
                    'a': stats['a'],
                    'pm': stats['pm']
                })
        else:
            # Forward: sustained scoring across decade
            if gp > 250 and pts > 150:  # 28+ GP/season, 17+ PTS/season
                filtered.append({
                    'name': name,
                    'team': team,
                    'pos': pos,
                    'gp': gp,
                    'pts': pts,
                    'g': stats['g'],
                    'a': stats['a'],
                    'pm': stats['pm']
                })
    
    # Sort by total points (descending)
    all_players = list(players_agg.items())
    all_players.sort(key=lambda x: x[1]['pts'], reverse=True)
    
    print(f"\nTop 20 players by total points (before filtering):")
    for i, ((name, team, pos), stats) in enumerate(all_players[:20], 1):
        print(f"{i}. {name} ({pos}, {team}): GP={stats['gp']}, PTS={stats['pts']}")
    
    filtered.sort(key=lambda x: x['pts'], reverse=True)
    
    # Generate JavaScript objects
    output = []
    for player in filtered:
        name = player['name']
        team = player['team']
        pos = player['pos']
        gp = player['gp']
        g = player['g']
        a = player['a']
        pts = player['pts']
        pm = player['pm']
        
        # Calculate per-game stats
        gpg = round(g / gp, 2) if gp > 0 else 0
        apg = round(a / gp, 2) if gp > 0 else 0
        ppg = round(pts / gp, 2) if gp > 0 else 0
        pm_pg = round(pm / gp, 2) if gp > 0 else 0
        
        # Assign tags
        tags = []
        if ppg > 1.0:
            tags.append('TIMELESS')
        elif ppg > 0.7:
            tags.append('OFF_ANCHOR')
        if pos == 'D' and pm_pg > 0.3:
            tags.append('DEF_ANCHOR')
        
        player_id = sanitize_id(name) + era[0]  # e.g., 'waynegretzky6'
        positions = POS_MAP.get(pos, [pos])
        
        js_obj = (
            f"    {{ id: '{player_id}', name: '{name}', team: '{team}', era: '{era}', "
            f"positions: {positions}, gpg: {gpg}, apg: {apg}, ppg: {ppg}, pm: {pm_pg}, "
            f"tags: {tags} }}"
        )
        output.append(js_obj)
    
    return output, players_seasons


if __name__ == '__main__':
    filepath = 'HOLY NHL DATA.xlsx'
    
    if not os.path.exists(filepath):
        print(f"Error: {filepath} not found in current directory")
        exit(1)
    
    print(f"Reading {filepath}...")
    era = '60s'
    
    try:
        players, seasons_data = parse_excel_nhl(filepath, era=era)
    except Exception as e:
        print(f"Error reading Excel file: {e}")
        exit(1)
    
    print(f"\n// Found {len(players)} notable 60s players (volume-filtered)\n")
    print("// ===== PLAYERS ARRAY (aggregate stats for drafting) =====\n")
    for player_obj in players:
        print(player_obj + ",")
    
    print("\n\n// ===== PLAYER_SEASONS (individual season data) =====\n")
    print("export const PLAYER_SEASONS = {")
    
    for player_id, seasons in sorted(seasons_data.items()):
        print(f"  '{player_id}': [")
        for season_data in seasons:
            print(f"    {{ season: '{season_data['season']}', gp: {season_data['gp']}, g: {season_data['g']}, a: {season_data['a']}, pts: {season_data['pts']}, pm: {season_data['pm']}, team: '{season_data['team']}' }},")
        print("  ],")
    
    print("};")
