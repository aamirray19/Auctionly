import Papa from 'papaparse';
import type { PlayerSeed, Result, Team } from './auction.ts';
import { moneyValue, type Unit } from './money.ts';

export type CsvSource = { headers: string[]; rows: string[][] };

export function readCsv(text: string): CsvSource {
  const parsed = Papa.parse<string[]>(text, { delimiter: ',', skipEmptyLines: true });
  if (parsed.errors.length)
    throw new Error('This CSV could not be read. Check for unclosed quotes or export it as a CSV again.');
  const [header, ...rows] = parsed.data;
  if (!header || !header.some((value) => value.trim()) || !rows.length)
    throw new Error('The CSV needs a header row and at least one player row.');
  return { headers: header.map((value) => value.trim()), rows };
}

export function playerNames(source: CsvSource, column: number) {
  if (!Number.isInteger(column) || !source.headers[column])
    return { names: [], blanks: 0, repeats: new Set<string>() };
  const names: string[] = [];
  const repeats = new Set<string>();
  const seen = new Set<string>();
  let blanks = 0;
  for (const row of source.rows) {
    const name = row[column]?.trim();
    if (!name) {
      blanks++;
      continue;
    }
    const normalized = name.toLowerCase();
    if (seen.has(normalized)) repeats.add(normalized);
    seen.add(normalized);
    names.push(name);
  }
  return { names, blanks, repeats };
}

export function uniquePlayerNames(names: string[]): string[] {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function playerRecords(source: CsvSource, column: number) {
  const ageColumn = source.headers.findIndex((header) => /^age$/i.test(header));
  const positionColumn = source.headers.findIndex((header) => /^position$/i.test(header));
  const { blanks, repeats } = playerNames(source, column);
  if (!source.headers[column]) return { players: [] as PlayerSeed[], blanks, repeats };
  const players: PlayerSeed[] = [];
  for (const [index, row] of source.rows.entries()) {
    const name = row[column]?.trim();
    if (!name) continue;
    const rawAge = ageColumn < 0 ? '' : row[ageColumn]?.trim() ?? '';
    const age = rawAge === '' ? null : Number(rawAge);
    if (age !== null && (!Number.isInteger(age) || age < 0 || age > 120))
      throw new Error(`Age on CSV row ${index + 2} must be a whole number from 0 to 120 or blank.`);
    const position = positionColumn < 0 ? null : row[positionColumn]?.trim() || null;
    if (position && position.length > 80)
      throw new Error(`Position on CSV row ${index + 2} is too long.`);
    players.push({ name, age, position });
  }
  return { players, blanks, repeats };
}

export function uniquePlayerRecords(players: PlayerSeed[]): PlayerSeed[] {
  const seen = new Set<string>();
  return players.filter((player) => {
    const key = player.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function resultsCsv(entries: Result[], teams: Array<Team & { remaining: number }>, unit: Unit, maxPlayers: number): string {
  const byId = new Map(teams.map((team) => [team.id, team]));
  return Papa.unparse(
    {
      fields: ['Record', 'Team', 'Captain', 'Player', 'Age', 'Position', 'Status', 'Sale price', 'Round', 'Starting budget', 'Remaining budget', 'Player limit', 'Unit'],
      data: [
        ...teams.map((team) => ['Team', team.name, team.captain, '', '', '', '', '', '', moneyValue(team.budget), moneyValue(team.remaining), maxPlayers, unit]),
        ...entries.map(({ player, outcome, round }) => {
          const team = outcome.status === 'sold' ? byId.get(outcome.teamId) : undefined;
          return ['Player', team?.name ?? '', team?.captain ?? '', player.name, player.age ?? '', player.position ?? '', outcome.status === 'sold' ? 'Sold' : 'Unsold', outcome.status === 'sold' ? moneyValue(outcome.price) : '', round, '', '', '', unit];
        }),
      ],
    },
    { escapeFormulae: /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/ },
  );
}
