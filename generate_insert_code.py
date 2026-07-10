#!/usr/bin/env python3
"""
Generate formatted JavaScript for data.js insertion
"""

import sys

# Run parser and capture output
import subprocess
result = subprocess.run(['python', 'parse_excel_nhl.py'], capture_output=True, text=True)
output = result.stdout

# Split into sections
lines = output.split('\n')

# Find PLAYERS section
players_start_idx = None
players_end_idx = None
seasons_start_idx = None

for i, line in enumerate(lines):
    if '// Found' in line and 'notable 60s players' in line:
        players_start_idx = i + 2  # Skip blank line
    if '// ===== PLAYER_SEASONS' in line:
        players_end_idx = i
    if 'export const PLAYER_SEASONS' in line:
        seasons_start_idx = i

# Extract player objects
if players_start_idx and players_end_idx:
    players_lines = lines[players_start_idx:players_end_idx]
    print("// 60s (Real Hockey Reference data)")
    for line in players_lines:
        if line.strip():
            print(line)

print("\n")

# Extract seasons data
if seasons_start_idx:
    seasons_lines = lines[seasons_start_idx:]
    for line in seasons_lines:
        if line.strip():
            print(line)
