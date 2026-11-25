import Papa from 'papaparse';
import type { Result, Team } from './auction.ts';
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

export function resultsCsv(entries: Result[], teams: Team[], unit: Unit): string {
  const names = new Map(teams.map((team) => [team.id, team.name]));
  return Papa.unparse(
    {
      fields: ['Player', 'Status', 'Team', 'Sale price', 'Unit'],
      data: entries.map(({ player, outcome }) => [
        player.name,
        outcome.status === 'sold' ? 'Sold' : 'Unsold',
        outcome.status === 'sold' ? (names.get(outcome.teamId) ?? '') : '',
        outcome.status === 'sold' ? moneyValue(outcome.price) : '',
        unit,
      ]),
    },
    { escapeFormulae: /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/ },
  );
}
