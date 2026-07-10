#!/usr/bin/env python3
"""
Universal NHL Data Scraper - Parse Excel workbooks and generate JavaScript data exports.

Handles:
- Multiple sheets (one per season)
- Skaters (with G, A, PTS, +/- stats)
- Goalies (with GP, W, SV%, GAA, SO stats)
- Auto-detection of position and era
- Decade-aggregate filtering
- Season-by-season data storage

Usage:
    python scrape_nhl_data.py <excel_file> <era_name> [--min-gp N] [--min-pts N]
"""

import openpyxl
import sys
from collections import defaultdict
from pathlib import Path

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


def sanitize_id(name, era):
    """Convert 'Wayne Gretzky' + '60s' -> 'waynegretzky6'"""
    clean = name.lower().replace(' ', '').replace("'", "").replace(".", "")
    era_suffix = era[0] if era else ''
    return f"{clean}{era_suffix}"


def parse_season_from_sheet(sheet_name):
    """Convert '60-61' -> '1960-1961' or '2020-21' -> '2020-2021'"""
    if '-' not in sheet_name:
        return sheet_name
    
    parts = sheet_name.split('-')
    year1_short = int(parts[0])
    year2_short = int(parts[1])
    
    # Detect century: if < 40, assume 20xx; else 19xx
    year1 = 2000 + year1_short if year1_short < 40 else 1900 + year1_short
    year2 = 2000 + year2_short if year2_short < 40 else 1900 + year2_short
    
    return f"{year1}-{year2:04d}"


def detect_column_indices(header_row):
    """Find column indices based on header names (case-insensitive)"""
    header = [str(h).strip().lower() if h else '' for h in header_row]
    
    indices = {
        'rank': None, 'player': None, 'age': None, 'team': None, 'pos': None,
        'gp': None, 'g': None, 'a': None, 'pts': None, 'pm': None,
        'w': None, 'l': None, 'sv': None, 'gaa': None, 'so': None, 'sv_pct': None
    }
    
    for i, h in enumerate(header):
        # Use exact matches first to avoid conflicts
        if h == 'rk' or h == 'rank':
            indices['rank'] = i
        elif h == 'player':
            indices['player'] = i
        elif h == 'age':
            indices['age'] = i
        elif h == 'tm' or h == 'team':
            indices['team'] = i
        elif h == 'pos':
            indices['pos'] = i
        elif h == 'gp':
            indices['gp'] = i
        elif h == 'g' and indices['g'] is None:  # Take first 'g'
            indices['g'] = i
        elif h == 'a' and indices['a'] is None:  # Take first 'a'
            indices['a'] = i
        elif h == 'pts' or h == 'p':
            indices['pts'] = i
        elif h == '+/-' or h == 'plus_minus' or ('+' in h and '-' in h):
            indices['pm'] = i
        elif h == 'w' or h == 'wins':
            indices['w'] = i
        elif h == 'l' or h == 'losses':
            indices['l'] = i
        elif 'sv%' in h or 'sv_pct' in h or (h == 'sv' and 'sv_pct' not in indices):
            indices['sv_pct'] = i
        elif h == 'gaa' or 'goals against' in h:
            indices['gaa'] = i
        elif h == 'so' or 'shutout' in h:
            indices['so'] = i
    
    return indices


def read_excel_sheets(filepath, era):
    """Load and parse all sheets from Excel workbook"""
    workbook = openpyxl.load_workbook(filepath, data_only=True)
    
    skaters_agg = {}  # key: (name, team, pos), value: aggregated stats
    goalies_agg = {}   # key: (name, team), value: aggregated goalie stats
    season_data = defaultdict(list)  # key: player_id, value: list of {season, stats}
    
    valid_positions = {'C', 'LW', 'RW', 'D', 'LD', 'RD', 'G'}
    
    print(f"Found {len(workbook.sheetnames)} sheets: {', '.join(workbook.sheetnames)}\n")
    
    for sheet_name in workbook.sheetnames:
        sheet = workbook[sheet_name]
        season_year = parse_season_from_sheet(sheet_name)
        
        rows = list(sheet.iter_rows(values_only=True))
        
        # Skip empty sheets
        if len(rows) < 10:
            print(f"Skipping {sheet_name} (insufficient data)")
            continue
        
        print(f"Reading {sheet_name} ({season_year})...")
        
        # Find header row
        header_row = None
        data_start = 0
        for i, row in enumerate(rows):
            if row[1] and 'player' in str(row[1]).lower():
                header_row = row
                data_start = i + 1
                break
        
        if not header_row:
            print(f"  Warning: Could not find header in {sheet_name}")
            continue
        
        col_idx = detect_column_indices(header_row)
        
        for row_idx in range(data_start, len(rows)):
            row = rows[row_idx]
            
            try:
                # Extract base info
                name = str(row[col_idx['player']]).strip() if col_idx['player'] is not None and row[col_idx['player']] else None
                team_abbr = str(row[col_idx['team']]).strip() if col_idx['team'] is not None and row[col_idx['team']] else None
                pos = str(row[col_idx['pos']]).strip() if col_idx['pos'] is not None and row[col_idx['pos']] else None
                gp = int(row[col_idx['gp']]) if col_idx['gp'] is not None and row[col_idx['gp']] else 0
                
                # Skip invalid rows
                if not name or name in ['Player', 'League Average'] or not team_abbr or not pos:
                    continue
                if team_abbr not in TEAM_MAP:
                    continue
                if pos not in valid_positions:
                    continue  # Skip invalid positions like 'GP', 'W', etc.
                
                team = TEAM_MAP[team_abbr]
                player_id = sanitize_id(name, era)
                
                # **GOALIE**: Use GP, W, SV%, GAA, SO
                if pos == 'G':
                    w = int(row[col_idx['w']]) if col_idx['w'] is not None and row[col_idx['w']] else 0
                    sv_pct = float(row[col_idx['sv_pct']]) if col_idx['sv_pct'] is not None and row[col_idx['sv_pct']] else 0.0
                    gaa = float(row[col_idx['gaa']]) if col_idx['gaa'] is not None and row[col_idx['gaa']] else 0.0
                    so = int(row[col_idx['so']]) if col_idx['so'] is not None and row[col_idx['so']] else 0
                    
                    key = (name, team)
                    if key not in goalies_agg:
                        goalies_agg[key] = {'gp': 0, 'w': 0, 'sv_pct_sum': 0, 'gaa_sum': 0, 'so': 0, 'count': 0}
                    
                    goalies_agg[key]['gp'] += gp
                    goalies_agg[key]['w'] += w
                    goalies_agg[key]['sv_pct_sum'] += sv_pct
                    goalies_agg[key]['gaa_sum'] += gaa
                    goalies_agg[key]['so'] += so
                    goalies_agg[key]['count'] += 1
                    
                    # Season-by-season
                    season_data[player_id].append({
                        'season': season_year,
                        'gp': gp,
                        'w': w,
                        'sv_pct': sv_pct,
                        'gaa': gaa,
                        'so': so,
                        'team': team,
                        'pos': 'G'
                    })
                
                # **SKATER**: Use GP, G, A, PTS, +/-
                else:
                    g = int(row[col_idx['g']]) if col_idx['g'] is not None and row[col_idx['g']] else 0
                    a = int(row[col_idx['a']]) if col_idx['a'] is not None and row[col_idx['a']] else 0
                    pts = int(row[col_idx['pts']]) if col_idx['pts'] is not None and row[col_idx['pts']] else 0
                    pm = int(row[col_idx['pm']]) if col_idx['pm'] is not None and row[col_idx['pm']] else 0
                    
                    key = (name, team, pos)
                    if key not in skaters_agg:
                        skaters_agg[key] = {'gp': 0, 'g': 0, 'a': 0, 'pts': 0, 'pm': 0}
                    
                    skaters_agg[key]['gp'] += gp
                    skaters_agg[key]['g'] += g
                    skaters_agg[key]['a'] += a
                    skaters_agg[key]['pts'] += pts
                    skaters_agg[key]['pm'] += pm
                    
                    # Season-by-season
                    season_data[player_id].append({
                        'season': season_year,
                        'gp': gp,
                        'g': g,
                        'a': a,
                        'pts': pts,
                        'pm': pm,
                        'team': team,
                        'pos': pos
                    })
            
            except (ValueError, TypeError, IndexError) as e:
                continue
    
    return skaters_agg, goalies_agg, season_data


def filter_players(skaters_agg, goalies_agg, min_gp_f=100, min_pts_f=50, min_gp_d=80, min_pts_d=30, min_gp_g=30):
    """Filter players by volume thresholds"""
    filtered_skaters = []
    filtered_goalies = []
    
    # Filter skaters
    for (name, team, pos), stats in skaters_agg.items():
        gp = stats['gp']
        pts = stats['pts']
        
        if pos == 'D':
            if gp >= min_gp_d and pts >= min_pts_d:
                filtered_skaters.append(('skater', name, team, pos, stats))
        else:
            if gp >= min_gp_f and pts >= min_pts_f:
                filtered_skaters.append(('skater', name, team, pos, stats))
    
    # Filter goalies
    for (name, team), stats in goalies_agg.items():
        gp = stats['gp']
        if gp >= min_gp_g:
            filtered_goalies.append(('goalie', name, team, stats))
    
    # Sort by productivity
    filtered_skaters.sort(key=lambda x: x[4]['pts'], reverse=True)
    filtered_goalies.sort(key=lambda x: x[3]['w'], reverse=True)
    
    return filtered_skaters, filtered_goalies


def generate_js_objects(skaters, goalies, era):
    """Generate JavaScript player objects"""
    output = []
    
    for item_type, name, team, pos, stats in skaters:
        gp = stats['gp']
        g = stats['g']
        a = stats['a']
        pts = stats['pts']
        pm = stats['pm']
        
        gpg = round(g / gp, 2) if gp > 0 else 0
        apg = round(a / gp, 2) if gp > 0 else 0
        ppg = round(pts / gp, 2) if gp > 0 else 0
        pm_pg = round(pm / gp, 2) if gp > 0 else 0
        
        tags = []
        if ppg > 1.0:
            tags.append('TIMELESS')
        elif ppg > 0.7:
            tags.append('OFF_ANCHOR')
        if pos in ['D', 'LD', 'RD'] and pm_pg > 0.3:
            tags.append('DEF_ANCHOR')
        
        player_id = sanitize_id(name, era)
        positions = POS_MAP.get(pos, [pos])
        
        js_obj = (
            f"{{ id: '{player_id}', name: '{name}', team: '{team}', era: '{era}', "
            f"positions: {positions}, gpg: {gpg}, apg: {apg}, ppg: {ppg}, pm: {pm_pg}, "
            f"tags: {tags} }}"
        )
        output.append(js_obj)
    
    for item_type, name, team, stats in goalies:
        gp = stats['gp']
        w = stats['w']
        sv_pct = round(stats['sv_pct_sum'] / stats['count'], 3) if stats['count'] > 0 else 0.0
        gaa = round(stats['gaa_sum'] / stats['count'], 2) if stats['count'] > 0 else 0.0
        so = stats['so']
        
        player_id = sanitize_id(name, era)
        
        # Goalies use sv, gaa, w instead of ppg, apg, gpg
        js_obj = (
            f"{{ id: '{player_id}', name: '{name}', team: '{team}', era: '{era}', "
            f"positions: ['G'], gpg: {w / gp if gp > 0 else 0:.2f}, apg: {gaa:.2f}, ppg: {sv_pct}, "
            f"pm: {so}, tags: [] }}"
        )
        output.append(js_obj)
    
    return output


def generate_season_export(season_data):
    """Generate PLAYER_SEASONS JavaScript export"""
    lines = ["export const PLAYER_SEASONS = {"]
    
    for player_id in sorted(season_data.keys()):
        seasons = season_data[player_id]
        lines.append(f"  '{player_id}': [")
        
        for season in seasons:
            if season['pos'] == 'G':
                line = (
                    f"    {{ season: '{season['season']}', gp: {season['gp']}, "
                    f"w: {season['w']}, sv_pct: {season['sv_pct']}, gaa: {season['gaa']}, "
                    f"so: {season['so']}, team: '{season['team']}' }},"
                )
            else:
                line = (
                    f"    {{ season: '{season['season']}', gp: {season['gp']}, "
                    f"g: {season['g']}, a: {season['a']}, pts: {season['pts']}, "
                    f"pm: {season['pm']}, team: '{season['team']}' }},"
                )
            lines.append(line)
        
        lines.append("  ],")
    
    lines.append("};")
    return "\n".join(lines)


def main():
    if len(sys.argv) < 3:
        print(f"Usage: {sys.argv[0]} <excel_file> <era_name>")
        print(f"Example: {sys.argv[0]} HOLY_NHL_DATA.xlsx 60s")
        sys.exit(1)
    
    excel_file = sys.argv[1]
    era = sys.argv[2]
    
    if not Path(excel_file).exists():
        print(f"Error: File not found: {excel_file}")
        sys.exit(1)
    
    print(f"\n{'='*60}")
    print(f"NHL Data Scraper - {era}")
    print(f"{'='*60}\n")
    
    # Parse Excel
    skaters_agg, goalies_agg, season_data = read_excel_sheets(excel_file, era)
    
    print(f"\nTotal skaters: {len(skaters_agg)}")
    print(f"Total goalies: {len(goalies_agg)}")
    
    # Filter
    skaters, goalies = filter_players(skaters_agg, goalies_agg)
    
    print(f"Filtered skaters: {len(skaters)}")
    print(f"Filtered goalies: {len(goalies)}")
    
    # Generate output
    players_js = generate_js_objects(skaters, goalies, era)
    seasons_export = generate_season_export(season_data)
    
    # Save outputs
    with open(f'INSERT_PLAYERS_{era}.txt', 'w', encoding='utf-8') as f:
        f.write(f"  // {era} - Real Hockey Reference Data\n")
        for obj in players_js:
            f.write(f"  {obj},\n")
    
    with open(f'INSERT_PLAYER_SEASONS.txt', 'w', encoding='utf-8') as f:
        f.write(seasons_export)
    
    print(f"\n✓ Saved INSERT_PLAYERS_{era}.txt ({len(players_js)} players)")
    print(f"✓ Saved INSERT_PLAYER_SEASONS.txt")
    print(f"\n{skaters[0] if skaters else 'No skaters'}")
    print(f"{goalies[0] if goalies else 'No goalies'}")


if __name__ == '__main__':
    main()
