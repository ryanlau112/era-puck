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
import re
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


def sanitize_base_id(name):
    """Convert 'Wayne Gretzky' -> 'waynegretzky' (no era suffix)."""
    return name.lower().replace(' ', '').replace("'", "").replace(".", "")


def parse_season_from_sheet(sheet_name):
    """Convert season labels like '60-61' or '2000-01' into 'YYYY-YYYY'."""
    text = str(sheet_name).strip()
    m = re.search(r"(\d{2,4})\D+(\d{2,4})", text)
    if not m:
        return text

    raw_y1, raw_y2 = m.group(1), m.group(2)

    if len(raw_y1) == 4:
        year1 = int(raw_y1)
    else:
        y1 = int(raw_y1)
        year1 = 2000 + y1 if y1 < 40 else 1900 + y1

    if len(raw_y2) == 4:
        year2 = int(raw_y2)
    else:
        y2 = int(raw_y2)
        century = (year1 // 100) * 100
        year2 = century + y2
        if year2 < year1:
            year2 += 100

    return f"{year1}-{year2:04d}"


def era_start_year(era):
    """Return start year for era labels like 60s, 90s, 2000s, 2010s."""
    era_text = str(era).strip().lower()
    m = re.match(r"^(\d{2,4})s$", era_text)
    if not m:
        raise ValueError(f"Unsupported era format: {era}")

    base = int(m.group(1))
    if base < 100:
        return 2000 + base if base < 40 else 1900 + base
    return base


def sheet_belongs_to_era(sheet_name, era):
    """Whether sheet's start season year falls within the requested decade."""
    season = parse_season_from_sheet(sheet_name)
    m = re.match(r"^(\d{4})-(\d{4})$", season)
    if not m:
        return False

    season_start = int(m.group(1))
    start = era_start_year(era)
    return start <= season_start <= start + 9


def season_start_year(sheet_name):
    """Extract start year from a sheet name. Returns None if not parseable."""
    season = parse_season_from_sheet(sheet_name)
    m = re.match(r"^(\d{4})-(\d{4})$", season)
    if not m:
        return None
    return int(m.group(1))


def year_to_era_label(year):
    """Map a year to era label style used by the app (60s, 2000s, etc)."""
    decade = (year // 10) * 10
    if decade >= 2000:
        return f"{decade}s"
    return f"{str(decade)[-2:]}s"


def detect_eras_in_workbook(filepath):
    """Return sorted era labels present in workbook sheet names."""
    workbook = openpyxl.load_workbook(filepath, data_only=True)
    eras = set()
    for sheet_name in workbook.sheetnames:
        start_year = season_start_year(sheet_name)
        if start_year is None:
            continue
        eras.add(year_to_era_label(start_year))

    def era_sort_key(era_label):
        return era_start_year(era_label)

    return sorted(eras, key=era_sort_key)


def normalize_header_cell(value):
    if value is None:
        return ''
    return str(value).strip().lower().replace('_', '').replace(' ', '')


def detect_section_columns(header_row):
    """Detect one or more stat sections from a header row.

    Some sheets contain two side-by-side tables on the same row:
    - left: regular season
    - right: playoffs
    """
    header = [normalize_header_cell(h) for h in header_row]

    player_cols = [i for i, h in enumerate(header) if h == 'player']
    if not player_cols:
        return []

    sections = []
    boundaries = player_cols + [len(header)]

    for idx, start_col in enumerate(player_cols):
        end_col = boundaries[idx + 1]
        cols = {
            'rank': None, 'player': start_col, 'age': None, 'team': None, 'pos': None,
            'gp': None, 'g': None, 'a': None, 'pts': None, 'pm': None,
            'w': None, 'l': None, 'sv_pct': None, 'gaa': None, 'so': None
        }

        for i in range(start_col, end_col):
            h = header[i]
            if not h:
                continue

            if h in {'rk', 'rank'} and cols['rank'] is None:
                cols['rank'] = i
            elif h == 'age' and cols['age'] is None:
                cols['age'] = i
            elif h in {'tm', 'team'} and cols['team'] is None:
                cols['team'] = i
            elif h == 'pos' and cols['pos'] is None:
                cols['pos'] = i
            elif h == 'gp' and cols['gp'] is None:
                cols['gp'] = i
            elif h == 'g' and cols['g'] is None:
                cols['g'] = i
            elif h == 'a' and cols['a'] is None:
                cols['a'] = i
            elif h in {'pts', 'p'} and cols['pts'] is None:
                cols['pts'] = i
            elif h in {'+/-', '+-'} and cols['pm'] is None:
                cols['pm'] = i
            elif h in {'w', 'wins'} and cols['w'] is None:
                cols['w'] = i
            elif h in {'l', 'losses'} and cols['l'] is None:
                cols['l'] = i
            elif h in {'sv%', 'svpct', 'sv'} and cols['sv_pct'] is None:
                cols['sv_pct'] = i
            elif h in {'gaa'} and cols['gaa'] is None:
                cols['gaa'] = i
            elif h in {'so', 'shutout', 'shutouts'} and cols['so'] is None:
                cols['so'] = i

        if cols['player'] is not None and cols['team'] is not None and cols['gp'] is not None:
            sections.append(cols)

    return sections


def to_int(value, default=0):
    if value is None or value == '':
        return default
    try:
        return int(value)
    except (ValueError, TypeError):
        try:
            return int(float(value))
        except (ValueError, TypeError):
            return default


def to_float(value, default=0.0):
    if value is None or value == '':
        return default
    try:
        return float(value)
    except (ValueError, TypeError):
        return default


def parse_player_row(row, cols, valid_positions):
    """Parse one player row for a specific section. Returns dict or None."""
    name = str(row[cols['player']]).strip() if cols['player'] is not None and row[cols['player']] else None
    team_abbr = str(row[cols['team']]).strip() if cols['team'] is not None and row[cols['team']] else None
    pos = str(row[cols['pos']]).strip() if cols['pos'] is not None and row[cols['pos']] else None
    gp = to_int(row[cols['gp']]) if cols['gp'] is not None else 0

    if not name or name in {'Player', 'League Average'} or not team_abbr or not pos:
        return None
    if team_abbr not in TEAM_MAP:
        return None
    if pos not in valid_positions:
        return None

    team = TEAM_MAP[team_abbr]

    if pos == 'G':
        # Some historical sheets include goalie rows where W/L/SV%/GAA/SO are in
        # fixed columns even when header labels are skater-oriented.
        # Fallback indices match observed Hockey Reference exports:
        #   GP=5, W=6, L=7, SV%=12, GAA=13, SO=14
        w = to_int(row[cols['w']]) if cols['w'] is not None else to_int(row[6] if len(row) > 6 else 0)
        l = to_int(row[cols['l']]) if cols['l'] is not None else to_int(row[7] if len(row) > 7 else 0)
        sv_pct = to_float(row[cols['sv_pct']]) if cols['sv_pct'] is not None else to_float(row[12] if len(row) > 12 else 0.0)
        gaa = to_float(row[cols['gaa']]) if cols['gaa'] is not None else to_float(row[13] if len(row) > 13 else 0.0)
        so = to_int(row[cols['so']]) if cols['so'] is not None else to_int(row[14] if len(row) > 14 else 0)

        return {
            'name': name,
            'team': team,
            'pos': pos,
            'gp': gp,
            'w': w,
            'l': l,
            'sv_pct': sv_pct,
            'gaa': gaa,
            'so': so,
            'is_goalie': True,
        }

    return {
        'name': name,
        'team': team,
        'pos': pos,
        'gp': gp,
        'g': to_int(row[cols['g']]) if cols['g'] is not None else 0,
        'a': to_int(row[cols['a']]) if cols['a'] is not None else 0,
        'pts': to_int(row[cols['pts']]) if cols['pts'] is not None else 0,
        'pm': to_int(row[cols['pm']]) if cols['pm'] is not None else 0,
        'is_goalie': False,
    }


def read_excel_sheets(filepath, era):
    """Load and parse all sheets from Excel workbook"""
    workbook = openpyxl.load_workbook(filepath, data_only=True)
    
    skaters_agg = {}  # key: (name, team, pos), value: aggregated stats
    goalies_agg = {}   # key: (name, team), value: aggregated goalie stats
    season_data = defaultdict(list)  # key: player_id, value: list of {season, stats}
    playoff_season_data = defaultdict(list)  # key: player_id, value: playoff season stats
    
    valid_positions = {'C', 'LW', 'RW', 'D', 'LD', 'RD', 'G'}
    
    print(f"Found {len(workbook.sheetnames)} sheets: {', '.join(workbook.sheetnames)}")

    target_sheets = [s for s in workbook.sheetnames if sheet_belongs_to_era(s, era)]
    if not target_sheets:
        print(f"No sheets matched era {era}; falling back to all sheets.\n")
        target_sheets = workbook.sheetnames
    else:
        print(f"Using {len(target_sheets)} sheets for era {era}: {', '.join(target_sheets)}\n")

    for sheet_name in target_sheets:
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
        
        sections = detect_section_columns(header_row)
        if not sections:
            print(f"  Warning: Could not detect stat sections in {sheet_name}")
            continue

        # Convention: first section = regular season; second (if present) = playoffs
        regular_cols = sections[0]
        playoff_cols = sections[1] if len(sections) > 1 else None
        
        for row_idx in range(data_start, len(rows)):
            row = rows[row_idx]
            
            try:
                regular_stats = parse_player_row(row, regular_cols, valid_positions)
                if not regular_stats:
                    continue

                name = regular_stats['name']
                team = regular_stats['team']
                pos = regular_stats['pos']
                player_id = sanitize_id(name, era)

                if regular_stats['is_goalie']:
                    # Skip duplicate/empty goalie summary rows that have GP but no
                    # actual goalie stat content in historical exports.
                    if (
                        regular_stats['gp'] > 0
                        and regular_stats['w'] == 0
                        and regular_stats['sv_pct'] == 0
                        and regular_stats['gaa'] == 0
                        and regular_stats['so'] == 0
                    ):
                        continue

                    key = (name, team)
                    if key not in goalies_agg:
                        goalies_agg[key] = {'gp': 0, 'w': 0, 'sv_pct_sum': 0, 'gaa_sum': 0, 'so': 0, 'count': 0}

                    goalies_agg[key]['gp'] += regular_stats['gp']
                    goalies_agg[key]['w'] += regular_stats['w']
                    goalies_agg[key]['sv_pct_sum'] += regular_stats['sv_pct']
                    goalies_agg[key]['gaa_sum'] += regular_stats['gaa']
                    goalies_agg[key]['so'] += regular_stats['so']
                    goalies_agg[key]['count'] += 1

                    season_data[player_id].append({
                        'season': season_year,
                        'gp': regular_stats['gp'],
                        'w': regular_stats['w'],
                        'sv_pct': regular_stats['sv_pct'],
                        'gaa': regular_stats['gaa'],
                        'so': regular_stats['so'],
                        'team': team,
                        'pos': 'G'
                    })
                else:
                    key = (name, team, pos)
                    if key not in skaters_agg:
                        skaters_agg[key] = {'gp': 0, 'g': 0, 'a': 0, 'pts': 0, 'pm': 0}

                    skaters_agg[key]['gp'] += regular_stats['gp']
                    skaters_agg[key]['g'] += regular_stats['g']
                    skaters_agg[key]['a'] += regular_stats['a']
                    skaters_agg[key]['pts'] += regular_stats['pts']
                    skaters_agg[key]['pm'] += regular_stats['pm']

                    season_data[player_id].append({
                        'season': season_year,
                        'gp': regular_stats['gp'],
                        'g': regular_stats['g'],
                        'a': regular_stats['a'],
                        'pts': regular_stats['pts'],
                        'pm': regular_stats['pm'],
                        'team': team,
                        'pos': pos
                    })

                # Parse right-side playoff section (if present) for storage only.
                if playoff_cols is not None:
                    playoff_stats = parse_player_row(row, playoff_cols, valid_positions)
                    if playoff_stats and playoff_stats['gp'] > 0:
                        # Keep playoff ids decade-agnostic so totals can be combined across eras.
                        playoff_player_id = sanitize_base_id(playoff_stats['name'])
                        if playoff_stats['is_goalie']:
                            playoff_season_data[playoff_player_id].append({
                                'season': season_year,
                                'gp': playoff_stats['gp'],
                                'w': playoff_stats['w'],
                                'l': playoff_stats['l'],
                                'sv_pct': playoff_stats['sv_pct'],
                                'gaa': playoff_stats['gaa'],
                                'so': playoff_stats['so'],
                                'team': playoff_stats['team'],
                                'pos': 'G'
                            })
                        else:
                            playoff_season_data[playoff_player_id].append({
                                'season': season_year,
                                'gp': playoff_stats['gp'],
                                'g': playoff_stats['g'],
                                'a': playoff_stats['a'],
                                'pts': playoff_stats['pts'],
                                'pm': playoff_stats['pm'],
                                'team': playoff_stats['team'],
                                'pos': playoff_stats['pos']
                            })

            except (ValueError, TypeError, IndexError):
                continue

    return skaters_agg, goalies_agg, season_data, playoff_season_data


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
        
        # Goalies use sv/gaa/w fields (not skater gpg/apg/ppg fields).
        js_obj = (
            f"{{ id: '{player_id}', name: '{name}', team: '{team}', era: '{era}', "
            f"positions: ['G'], sv: {sv_pct}, gaa: {gaa:.2f}, w: {w}, pm: {so}, tags: [] }}"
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


def generate_playoff_season_export(playoff_season_data):
    """Generate PLAYER_PLAYOFF_SEASONS JavaScript export"""
    lines = ["export const PLAYER_PLAYOFF_SEASONS = {"]

    for player_id in sorted(playoff_season_data.keys()):
        seasons = playoff_season_data[player_id]
        lines.append(f"  '{player_id}': [")

        for season in seasons:
            if season['pos'] == 'G':
                line = (
                    f"    {{ season: '{season['season']}', gp: {season['gp']}, "
                    f"w: {season['w']}, l: {season['l']}, sv_pct: {season['sv_pct']}, "
                    f"gaa: {season['gaa']}, so: {season['so']}, team: '{season['team']}' }},"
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


def generate_playoff_totals_export(playoff_season_data):
    """Generate combined playoff totals independent of decade buckets."""
    lines = ["export const PLAYER_PLAYOFF_TOTALS = {"]

    for player_id in sorted(playoff_season_data.keys()):
        seasons = playoff_season_data[player_id]
        has_skater_rows = any('g' in s or 'a' in s or 'pts' in s for s in seasons)

        if has_skater_rows:
            gp = sum(s.get('gp', 0) for s in seasons)
            g = sum(s.get('g', 0) for s in seasons)
            a = sum(s.get('a', 0) for s in seasons)
            pts = sum(s.get('pts', 0) for s in seasons)
            pm = sum(s.get('pm', 0) for s in seasons)
            lines.append(f"  '{player_id}': {{ gp: {gp}, g: {g}, a: {a}, pts: {pts}, pm: {pm} }},")
        else:
            gp = sum(s.get('gp', 0) for s in seasons)
            w = sum(s.get('w', 0) for s in seasons)
            l = sum(s.get('l', 0) for s in seasons)
            so = sum(s.get('so', 0) for s in seasons)

            sv_values = [s.get('sv_pct', 0.0) for s in seasons if s.get('sv_pct', 0.0) > 0]
            gaa_values = [s.get('gaa', 0.0) for s in seasons if s.get('gaa', 0.0) > 0]
            sv_pct = round(sum(sv_values) / len(sv_values), 3) if sv_values else 0.0
            gaa = round(sum(gaa_values) / len(gaa_values), 2) if gaa_values else 0.0

            lines.append(
                f"  '{player_id}': {{ gp: {gp}, w: {w}, l: {l}, sv_pct: {sv_pct}, gaa: {gaa}, so: {so} }},"
            )

    lines.append("};")
    return "\n".join(lines)


def run_for_era(excel_file, era):
    """Run full scrape/export pipeline for one era."""
    print(f"\n{'='*60}")
    print(f"NHL Data Scraper - {era}")
    print(f"{'='*60}\n")

    # Parse Excel
    skaters_agg, goalies_agg, season_data, playoff_season_data = read_excel_sheets(excel_file, era)

    print(f"\nTotal skaters: {len(skaters_agg)}")
    print(f"Total goalies: {len(goalies_agg)}")

    # Filter
    skaters, goalies = filter_players(skaters_agg, goalies_agg)

    print(f"Filtered skaters: {len(skaters)}")
    print(f"Filtered goalies: {len(goalies)}")

    # Generate output
    players_js = generate_js_objects(skaters, goalies, era)
    seasons_export = generate_season_export(season_data)
    playoff_seasons_export = generate_playoff_season_export(playoff_season_data)
    playoff_totals_export = generate_playoff_totals_export(playoff_season_data)

    # Save outputs
    with open(f'INSERT_PLAYERS_{era}.txt', 'w', encoding='utf-8') as f:
        f.write(f"  // {era} - Real Hockey Reference Data\n")
        for obj in players_js:
            f.write(f"  {obj},\n")

    with open(f'INSERT_PLAYER_SEASONS_{era}.txt', 'w', encoding='utf-8') as f:
        f.write(seasons_export)

    with open(f'INSERT_PLAYER_PLAYOFF_SEASONS_{era}.txt', 'w', encoding='utf-8') as f:
        f.write(playoff_seasons_export)

    with open(f'INSERT_PLAYER_PLAYOFF_TOTALS_{era}.txt', 'w', encoding='utf-8') as f:
        f.write(playoff_totals_export)

    print(f"\n✓ Saved INSERT_PLAYERS_{era}.txt ({len(players_js)} players)")
    print(f"✓ Saved INSERT_PLAYER_SEASONS_{era}.txt")
    print(f"✓ Saved INSERT_PLAYER_PLAYOFF_SEASONS_{era}.txt ({len(playoff_season_data)} players with playoff rows)")
    print(f"✓ Saved INSERT_PLAYER_PLAYOFF_TOTALS_{era}.txt")
    print(f"\n{skaters[0] if skaters else 'No skaters'}")
    print(f"{goalies[0] if goalies else 'No goalies'}")


def main():
    if len(sys.argv) < 3:
        print(f"Usage: {sys.argv[0]} <excel_file> <era_name|all>")
        print(f"Example: {sys.argv[0]} HOLY_NHL_DATA.xlsx 60s")
        print(f"Example: {sys.argv[0]} NHL DATA 60s-2020s.xlsx all")
        sys.exit(1)
    
    excel_file = sys.argv[1]
    era = sys.argv[2]
    
    if not Path(excel_file).exists():
        print(f"Error: File not found: {excel_file}")
        sys.exit(1)

    if era.lower() == 'all':
        eras = detect_eras_in_workbook(excel_file)
        if not eras:
            print("Error: Could not detect any eras from workbook sheet names.")
            sys.exit(1)

        print(f"Detected eras: {', '.join(eras)}")
        for detected_era in eras:
            run_for_era(excel_file, detected_era)
    else:
        run_for_era(excel_file, era)


if __name__ == '__main__':
    main()
