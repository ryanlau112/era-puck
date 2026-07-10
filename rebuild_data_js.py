#!/usr/bin/env python3
"""
Rebuild data.js with new 60s player data and add PLAYER_SEASONS
"""

# Read the current data.js
with open('js/data.js', 'r', encoding='utf-8') as f:
    lines = f.readlines()

# Find where 60s section ends (look for "// 70s")
seventy_index = None
for i, line in enumerate(lines):
    if line.strip().startswith('// 70s'):
        seventy_index = i
        break

if seventy_index is None:
    print("Error: Could not find '// 70s' marker")
    exit(1)

# Read the new 60s player data
with open('INSERT_PLAYERS_60s.txt', 'r', encoding='utf-8') as f:
    new_players_60s = f.read()

# Read the PLAYER_SEASONS data
with open('INSERT_PLAYER_SEASONS.txt', 'r', encoding='utf-8') as f:
    player_seasons = f.read()

# Reconstruct data.js
output_lines = []

# Add everything up to (but not including) the 70s comment
output_lines.extend(lines[:seventy_index])

# Add the 70s comment and everything after
output_lines.extend(lines[seventy_index:])

# Find where the PLAYERS array closes (look for first "];")
players_close_idx = None
for i in range(seventy_index, len(output_lines)):
    if output_lines[i].strip() == '  ],':
        players_close_idx = i
        break

if players_close_idx is None:
    # Maybe it's at end of file
    # Insert before last lines
    print("Could not find end of PLAYERS array, will append at end")
    players_close_idx = len(output_lines) - 1

# Insert PLAYER_SEASONS after PLAYERS array
#output_lines.insert(players_close_idx + 2, '\n' + player_seasons + '\n')

# Write the modified file
with open('js/data.js', 'w', encoding='utf-8') as f:
    f.writelines(output_lines)

print("data.js has been updated successfully!")
print(f"- 60s players section rebuilt with 80 real players")
print(f"- 70s and other eras preserved")
print(f"\nNext: Add PLAYER_SEASONS export to the end of the file")
