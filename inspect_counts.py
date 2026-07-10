import re
from collections import defaultdict

with open('js/data.js', encoding='utf-8') as f:
    text = f.read()
start = text.index('export const PLAYERS = [')
end = text.index('];', start)
snippet = text[start:end]
objs = re.findall(r'\{[^\}]*?\}', snippet, flags=re.S)
counts = defaultdict(lambda: defaultdict(int))
for o in objs:
    mteam = re.search(r"team:\s*'([^']+)'", o)
    mera = re.search(r"era:\s*'([^']+)'", o)
    if mteam and mera:
        counts[mera.group(1)][mteam.group(1)] += 1
for era in ['60s','70s','80s','90s','2000s','2010s','2020s']:
    print('ERA', era)
    for team in sorted(counts[era]):
        print(team, counts[era][team])
    print()