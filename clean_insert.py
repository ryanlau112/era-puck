#!/usr/bin/env python3
"""
Final: Generate clean JavaScript ready for data.js insertion
"""

import sys
import subprocess

# Run parser - suppress status messages
result = subprocess.run(['python', 'parse_excel_nhl.py'], capture_output=True, text=True)
output = result.stdout

# Parse output to extract sections
lines = output.split('\n')

print("\n========== COPY: PLAYERS ARRAY (60s section) ==========\n")
print("  // 60s - Real Hockey Reference Data (1960-61 through 1971-72)")

in_players = False
for i, line in enumerate(lines):
    # Start collecting after the "Found X notable" line
    if '// Found' in line and 'notable 60s players' in line:
        in_players = True
        continue
    
    # Stop at PLAYER_SEASONS section
    if '// ===== PLAYER_SEASONS' in line:
        in_players = False
        break
    
    if in_players and line.strip() and not line.startswith('Reading') and not line.startswith('Found'):
        print(line)

print("\n\n========== COPY: PLAYER_SEASONS (add after PLAYERS array closing bracket) ==========\n")

in_seasons = False
for i, line in enumerate(lines):
    if 'export const PLAYER_SEASONS' in line:
        in_seasons = True
    
    if in_seasons:
        print(line)
