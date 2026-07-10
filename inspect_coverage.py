import re
from collections import defaultdict

with open('js/data.js', encoding='utf-8') as f:
    text = f.read()

# parse TEAMS_BY_ERA mapping
by_era = {}
for era_block in re.findall(r"'([0-9a-z]+)':\s*\[(.*?)\]", text, flags=re.S):
    era, block = era_block
    if era not in ['60s','70s','80s','90s','2000s','2010s','2020s']:
        continue
    ids = re.findall(r"\{\s*id:\s*'([^']+)'", block)
    by_era[era] = ids

# parse PLAYERS
players = re.findall(r"\{[^\}]*?\}", text, flags=re.S)
player_by_era = defaultdict(list)
for p in players:
    mteam = re.search(r"team:\s*'([^']+)'", p)
    mera = re.search(r"era:\s*'([^']+)'", p)
    if mteam and mera:
        player_by_era[mera.group(1)].append(mteam.group(1))

for era in ['60s','70s','80s','90s','2000s','2010s','2020s']:
    teams_in_era = set(by_era[era])
    teams_with_players = set(player_by_era[era])
    missing = sorted(teams_in_era - teams_with_players)
    print('ERA', era)
    print(' total players', len(player_by_era[era]))
    print(' teams with players', len(teams_with_players), sorted(teams_with_players))
    print(' missing teams', missing)
    print()
