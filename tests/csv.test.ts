import assert from 'node:assert/strict';
import test from 'node:test';
import { playerNames, playerRecords, readCsv, resultsCsv } from '../src/lib/csv.ts';
import { formatMoney, parseMoney } from '../src/lib/money.ts';

test('imports only the selected CSV column and identifies skipped blanks and repeats', () => {
  const source = readCsv(
    'position,display name,notes\r\nCaptain,"Alex, Jr.",Internal\r\nIgnored,,Hidden\r\nOther,"Alex, Jr.",Private\r\n',
  );
  assert.deepEqual(playerNames(source, 1), {
    names: ['Alex, Jr.', 'Alex, Jr.'],
    blanks: 1,
    repeats: new Set(['alex, jr.']),
  });
  assert.throws(() => readCsv('Name,Other\n"bad,field'), /could not be read/);
});

test('imports optional age and position beside each selected player name', () => {
  const source = readCsv('Name,Age,Position,Building\nAlex Lee,19,Keeper,B2\nSam Ray,,Defence,B3\nRobin Das,22,,B1\n');
  assert.deepEqual(playerRecords(source, 0).players, [
    { name: 'Alex Lee', age: 19, position: 'Keeper' },
    { name: 'Sam Ray', age: null, position: 'Defence' },
    { name: 'Robin Das', age: 22, position: null },
  ]);
  assert.throws(() => playerRecords(readCsv('Name,Age\nAlex,unknown'), 0), /Age/);
});

test('exports formula-like player and team names as literal text and retains exact prices', () => {
  const csv = resultsCsv(
    [
      { player: { id: '1', name: ' =1+1', age: 19, position: 'Keeper' }, outcome: { status: 'sold', teamId: 'team', price: 12_345 }, round: 1 },
      { player: { id: '2', name: 'Sam' }, outcome: { status: 'unsold' }, round: 3 },
    ],
    [{ id: 'team', name: '@Falcons', captain: 'Jordan', budget: 25_000, remaining: 12_655 }],
    'Cr',
    2,
  );
  assert.match(csv, /Team,"'@Falcons",Jordan,,,.*,2,Cr/);
  assert.match(csv, /Player,"'@Falcons",Jordan,"' =1\+1",19,Keeper,Sold,1\.2345,1/);
  assert.match(csv, /Player,,,Sam,,,Unsold,,3/);
  assert.equal(parseMoney('0.0001'), 1);
  assert.equal(parseMoney('0.00001'), null);
  assert.equal(formatMoney(12_345, 'Cr'), '1.2345 Cr');
});
