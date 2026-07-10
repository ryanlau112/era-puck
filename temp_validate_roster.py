import csv
import re
from collections import Counter, defaultdict

with open('js/data.js', encoding='utf-8') as f:
    text = f.read()

# Validate duplicate IDs
ids = re.findall(r"id:\s*'([^']+)'", text)
dups = [i for i, c in Counter(ids).items() if c > 1]
if dups:
    print('duplicate ids:')
    for dup in dups:
        print(' ', dup)
else:
    print('duplicate ids: none')

# Extract curated players by team and era
players = []
for obj in re.findall(r"\{[^}]*?\}", text, flags=re.S):
    id_match = re.search(r"id:\s*'([^']+)'", obj)
    era_match = re.search(r"era:\s*'([^']+)'", obj)
    team_match = re.search(r"team:\s*'([^']+)'", obj)
    if id_match and era_match and team_match:
        players.append({
            'id': id_match.group(1),
            'team': team_match.group(1),
            'era': era_match.group(1),
        })

curated = defaultdict(lambda: defaultdict(list))
for p in players:
    curated[p['era']][p['team']].append(p['id'])

# Validation data
eras = ['60s', '70s', '80s', '90s', '2000s', '2010s', '2020s']
teams_by_era = {
    '60s': ['bos','chi','mtl','det','nyr','tor'],
    '70s': ['bos','chi','mtl','det','nyr','tor','phi','pit','nyi','wsh','la','stl','cal','dal','car','edm','van','col'],
    '80s': ['bos','chi','mtl','det','nyr','tor','phi','pit','nyi','wsh','la','stl','cal','dal','car','edm','van','col','nj'],
    '90s': ['bos','chi','mtl','det','nyr','tor','phi','pit','nyi','wsh','la','stl','cal','dal','car','edm','van','col','nj','sj','ott','tb','ana','nas'],
    '2000s': ['bos','chi','mtl','det','nyr','tor','phi','pit','nyi','wsh','la','stl','cal','dal','car','edm','van','col','nj','sj','ott','tb','ana','nas','wpg'],
    '2010s': ['bos','chi','mtl','det','nyr','tor','phi','pit','nyi','wsh','la','stl','cal','dal','car','edm','van','col','nj','sj','ott','tb','ana','nas','wpg','veg'],
    '2020s': ['bos','chi','mtl','det','nyr','tor','phi','pit','nyi','wsh','la','stl','cal','dal','car','edm','van','col','nj','sj','ott','tb','ana','nas','wpg','veg','sea','min'],
}
MIN_PLAYERS = 20

missing_rows = []
print('\nTeam/era curated counts:')
for era in eras:
    print(f'\n{era}')
    for team in teams_by_era[era]:
        count = len(curated[era][team])
        missing = max(0, MIN_PLAYERS - count)
        print(f'  {team}: {count} curated, {missing} missing')
        if missing:
            missing_rows.append({'era': era, 'team': team, 'current_count': count, 'missing': missing})

report_path = 'missing_roster_skeleton.csv'
with open(report_path, 'w', newline='', encoding='utf-8') as csvfile:
    writer = csv.DictWriter(csvfile, fieldnames=['era', 'team', 'current_count', 'missing'])
    writer.writeheader()
    for row in missing_rows:
        writer.writerow(row)

print(f'\nMissing roster summary written to {report_path}')
print('Use that CSV to track real players needed for each era/team.')
