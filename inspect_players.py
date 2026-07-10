import re
from collections import defaultdict

with open('js/data.js', encoding='utf-8') as f:
    text = f.read()

start = text.index('export const PLAYERS = [')
end = text.index('];', start)
snippet = text[start:end]
objs = re.findall(r'\{[^\}]*?\}', snippet, flags=re.S)
by_era = defaultdict(lambda: defaultdict(int))
for o in objs:
    mteam = re.search(r"team:\s*'([^']+)'", o)
    mera = re.search(r"era:\s*'([^']+)'", o)
    if mteam and mera:
        by_era[mera.group(1)][mteam.group(1)] += 1

for era in ['60s', '70s', '80s', '90s', '2000s', '2010s', '2020s']:
    print('ERA', era)
    era_teams = by_era.get(era, {})
    print(' total', sum(era_teams.values()))
    print(' teams', len(era_teams), sorted(era_teams.items()))
    print()
