"""
Extract PLAYERS and PLAYER_SEASONS from full output and prepare for insertion into data.js
"""

# Read the full output
with open('full_60s_data.txt', 'r', encoding='utf-16') as f:
    content = f.read()

# Find the PLAYERS array section
players_start = content.find("// ===== PLAYERS ARRAY")
players_end = content.find("// ===== PLAYER_SEASONS")

# Find the PLAYER_SEASONS section
seasons_start = content.find("export const PLAYER_SEASONS = {")
seasons_end = len(content)

# Extract the sections
players_section = content[players_start:players_end].strip()
seasons_section = content[seasons_start:seasons_end].strip()

# Get just the player objects (without the comments)
players_lines = players_section.split('\n')[2:]  # Skip comment lines
players_code = '\n'.join(players_lines)

print("===== INSERT THIS INTO data.js PLAYERS ARRAY (60s section) =====\n")
print(players_code)

print("\n\n===== ADD THIS TO data.js (after PLAYERS array) =====\n")
print(seasons_section)
