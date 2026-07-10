"""
Filter Hockey Reference data to notable players based on VOLUME (total games + total points),
not averages. This ensures we get fan-favorite players who played substantial minutes.
"""

import sys
from collections import defaultdict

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
    return name.lower().replace(' ', '').replace("'", "")

def parse_hockey_ref_data(text, era='60s'):
    """
    Parse Hockey Reference tab-separated data.
    Aggregate players across multiple rows (if they appear in multiple seasons).
    Filter by TOTAL games played and TOTAL points (volume), not averages.
    """
    players_agg = {}  # key: (name, team, pos), value: {gp, g, a, pts, pm, ...}
    
    for line in text.strip().split('\n'):
        if not line or line.startswith('Rk') or line.startswith('Player'):
            continue
        
        parts = line.split('\t')
        if len(parts) < 8:
            continue
        
        try:
            name = parts[1].strip()
            team_abbr = parts[3].strip()
            pos = parts[4].strip()
            gp = int(parts[5]) if parts[5].strip() else 0
            g = int(parts[6]) if parts[6].strip() else 0
            a = int(parts[7]) if parts[7].strip() else 0
            pts = int(parts[8]) if parts[8].strip() else 0
            pm = int(parts[9]) if parts[9].strip() else 0
        except (ValueError, IndexError):
            continue
        
        if team_abbr not in TEAM_MAP or not name:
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
    
    # Filter by volume: GP > 100 and PTS > 200 for skaters
    # (roughly 10+ games per season and 20+ points per season avg)
    # For defensemen: GP > 100 and PTS > 150
    # For goalies: GP > 20 (they don't score points)
    
    filtered = []
    for (name, team, pos), stats in players_agg.items():
        gp = stats['gp']
        pts = stats['pts']
        pos_normalized = POS_MAP.get(pos, [pos])[0] if pos in POS_MAP else pos
        
        # Volume-based filtering
        if pos == 'G':
            # Goalie: just needs substantial games
            if gp > 20:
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
            # Defenseman: lower point threshold
            if gp > 100 and pts > 150:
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
            # Forward: higher point threshold
            if gp > 100 and pts > 200:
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
        
        player_id = sanitize_id(name) + era[0]  # e.g., 'waynegretzky8'
        positions = POS_MAP.get(pos, [pos])
        
        js_obj = (
            f"    {{ id: '{player_id}', name: '{name}', team: '{team}', era: '{era}', "
            f"positions: {positions}, gpg: {gpg}, apg: {apg}, ppg: {ppg}, pm: {pm_pg}, "
            f"tags: {tags} }}"
        )
        output.append(js_obj)
    
    return output


if __name__ == '__main__':
    print("Paste Hockey Reference data (tab-separated), then press Ctrl+D (or Ctrl+Z on Windows) to finish:")
    print("(Expected format: Rk\\tPlayer\\tAge\\tTeam\\tPos\\tGP\\tG\\tA\\tPTS\\t+/-\\t...)")
    print()
    
    data = sys.stdin.read()
    
    # Try to determine era from first line or default to 60s
    era = '60s'
    
    players = parse_hockey_ref_data(data, era)
    
    print(f"\n// Found {len(players)} notable players (volume-filtered)\n")
    for player_obj in players:
        print(player_obj + ",")
