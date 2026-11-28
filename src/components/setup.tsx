'use client';

import {
  Check,
  CircleDollarSign,
  ClipboardCheck,
  FileSpreadsheet,
  Globe,
  LockKeyhole,
  UploadCloud,
  Users,
} from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import type { Config, PlayerSeed, Visibility } from '@/lib/auction';
import { playerRecords, readCsv, uniquePlayerRecords, type CsvSource } from '@/lib/csv';
import { formatMoney, moneyValue, parseMoney, UNITS } from '@/lib/money';
import { Button, Notice, Select } from './shared';

const steps = [
  { title: 'Teams', copy: 'Teams and captains', icon: Users },
  { title: 'Budgets', copy: 'Allocation and bid rules', icon: CircleDollarSign },
  { title: 'Players', copy: 'Import names from CSV', icon: FileSpreadsheet },
  { title: 'Review', copy: 'Confirm your setup', icon: ClipboardCheck },
];

const stepHeadings = [
  'Set up your teams',
  'Set budgets and bid rules',
  'Import your players',
  'Review your auction',
];
type TeamInput = { id: string; name: string; captain: string; budget: string };
function newTeam(): TeamInput {
  return { id: crypto.randomUUID(), name: '', captain: '', budget: '' };
}

export function SetupWizard({
  title,
  visibility,
  initial,
  onSave,
  onCancel,
  busy,
}: {
  title: string;
  visibility: Visibility;
  initial: Config | null;
  onSave: (config: Config) => Promise<boolean>;
  onCancel?: () => void;
  busy: boolean;
}) {
  const [step, setStep] = useState(0);
  const [count, setCount] = useState(String(initial?.teams.length ?? 2));
  const [teams, setTeams] = useState<TeamInput[]>(
    () =>
      initial?.teams.map((team) => ({ ...team, budget: moneyValue(team.budget) })) ?? [newTeam(), newTeam()],
  );
  const [allocation, setAllocation] = useState<Config['allocation']>(initial?.allocation ?? 'equal');
  const [equalBudget, setEqualBudget] = useState(initial ? moneyValue(initial.teams[0].budget) : '100');
  const [unit, setUnit] = useState<Config['unit']>(initial?.unit ?? 'Cr');
  const [base, setBase] = useState(initial ? moneyValue(initial.base) : '1');
  const [increment, setIncrement] = useState(initial ? moneyValue(initial.increment) : '0.5');
  const [maxPlayers, setMaxPlayers] = useState(String(initial?.maxPlayers ?? 2));
  const [timerSeconds, setTimerSeconds] = useState(String(initial?.timerSeconds ?? 60));
  const [players, setPlayers] = useState<PlayerSeed[]>(
    initial?.players ?? initial?.names?.map((name) => ({ name })) ?? [],
  );
  const [source, setSource] = useState<CsvSource | null>(null);
  const [fileName, setFileName] = useState('');
  const [column, setColumn] = useState('');
  const [omitDuplicates, setOmitDuplicates] = useState(false);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const importNumber = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const visibleTeams = teams.slice(0, Number(count));
  let imported: ReturnType<typeof playerRecords> | null = null;
  let importError = '';
  if (source && column) {
    try {
      imported = playerRecords(source, Number(column));
    } catch (error) {
      importError = error instanceof Error ? error.message : 'Check the player details in the CSV.';
    }
  }
  const currentPlayers = imported
    ? omitDuplicates
      ? uniquePlayerRecords(imported.players)
      : imported.players
    : players;

  function navigate(target: number) {
    setError('');
    setStep(target);
    requestAnimationFrame(() => heading.current?.focus());
  }

  function changeCount(value: string) {
    setCount(value);
    const size = Number(value);
    if (Number.isInteger(size) && size > teams.length && size <= 200)
      setTeams((old) => [...old, ...Array.from({ length: size - old.length }, newTeam)]);
  }

  function changeTeam(index: number, field: 'name' | 'captain' | 'budget', value: string) {
    setTeams((previous) => previous.map((team, i) => (i === index ? { ...team, [field]: value } : team)));
  }

  async function importFile(file?: File) {
    if (!file) return;
    const request = ++importNumber.current;
    setReading(true);
    setError('');
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error('Choose a CSV smaller than 4 MB.');
      const parsed = readCsv(await file.text());
      if (importNumber.current !== request) return;
      setSource(parsed);
      setFileName(file.name);
      setPlayers([]);
      setOmitDuplicates(false);
      const cue = parsed.headers.findIndex((label) => /^(name|player[ _-]?name|player)$/i.test(label));
      setColumn(cue >= 0 ? String(cue) : '');
    } catch (err) {
      if (importNumber.current === request)
        setError(err instanceof Error ? err.message : 'The file could not be opened.');
    } finally {
      if (importNumber.current === request) setReading(false);
    }
  }

  function setup(): Config {
    return {
      allocation,
      unit,
      base: parseMoney(base)!,
      increment: parseMoney(increment)!,
      maxPlayers: Number(maxPlayers),
      timerSeconds: Number(timerSeconds),
      players: currentPlayers,
      teams: visibleTeams.map((team) => ({
        id: team.id,
        name: team.name.trim(),
        captain: team.captain.trim(),
        budget: parseMoney(allocation === 'equal' ? equalBudget : team.budget)!,
      })),
    };
  }

  async function continueSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 0) {
      if (
        !Number.isInteger(Number(count)) ||
        Number(count) < 1 ||
        Number(count) > 200 ||
        visibleTeams.some((team) => !team.name.trim() || !team.captain.trim())
      ) {
        setError('Enter a name and captain for every team.');
        return;
      }
      if (new Set(visibleTeams.map((team) => team.name.trim().toLowerCase())).size !== visibleTeams.length) {
        setError('Use a different name for each team.');
        return;
      }
    }
    if (
      step === 1 &&
      (!parseMoney(base) ||
        !parseMoney(increment) ||
        visibleTeams.some((team) => parseMoney(allocation === 'equal' ? equalBudget : team.budget) === null))
    ) {
      setError('Enter a valid budget for each team and positive bid amounts with up to four decimal places.');
      return;
    }
    if (step === 1) {
      const slots = Number(maxPlayers);
      const seconds = Number(timerSeconds);
      if (!Number.isInteger(slots) || slots < 1 || !Number.isInteger(seconds) || seconds < 10 || seconds > 3600) {
        setError('Set a player limit and a timer from 10 seconds to 60 minutes.');
        return;
      }
      if (visibleTeams.some((team) => parseMoney(allocation === 'equal' ? equalBudget : team.budget)! < slots * parseMoney(base)!)) {
        setError('Each team needs enough budget to fill its player slots at the base price.');
        return;
      }
    }
    if (step === 2) {
      if (importError) {
        setError(importError);
        return;
      }
      if (!currentPlayers.length) {
        setError('Import a CSV and choose a column with at least one player name.');
        return;
      }
      if (currentPlayers.some((player) => player.name.length > 120)) {
        setError('Player names can be up to 120 characters. Update the CSV and try again.');
        return;
      }
      if (currentPlayers.length > visibleTeams.length * Number(maxPlayers)) {
        setError('Add enough team player slots for everyone in the CSV.');
        return;
      }
    }
    if (step === 3) {
      await onSave(setup());
      return;
    }
    navigate(step + 1);
  }

  return (
    <div className="wizard-grid">
      <aside className="wizard-sidebar" aria-label="Auction setup steps">
        {steps.map(({ title, copy, icon: Icon }, index) => (
          <button
            type="button"
            className={`wizard-step ${step === index ? 'active' : ''}`}
            key={title}
            aria-current={step === index ? 'step' : undefined}
            disabled={index > step || busy}
            onClick={() => navigate(index)}
          >
            <span className="step-icon">{index < step ? <Check size={19} /> : <Icon size={20} />}</span>
            <span>
              <strong>{title}</strong>
              <small>{copy}</small>
            </span>
          </button>
        ))}
      </aside>
      <form className="panel wizard-panel" onSubmit={continueSetup}>
        <div className="section-heading">
          <h2 tabIndex={-1} ref={heading}>
            {stepHeadings[step]}
          </h2>
          <p>
            {
              [
                'Enter the teams competing in this auction and their captains.',
                'Choose how teams receive their funds and how bids increase.',
                'Choose the name column. Age and Position are included automatically when present.',
                'Check these settings before opening the auction lobby.',
              ][step]
            }
          </p>
        </div>
        {step === 0 && (
          <div className="stack">
            <label className="short-field">
              Number of teams
              <input
                type="number"
                min={1}
                max={200}
                value={count}
                onChange={(event) => changeCount(event.target.value)}
                required
              />
            </label>
            <div className="team-inputs">
              {visibleTeams.map((team, index) => (
                <div className="team-input-row" key={team.id}>
                  <span className="team-index" aria-hidden="true">
                    {index + 1}
                  </span>
                  <label>
                    Team name
                    <input
                      value={team.name}
                      onChange={(event) => changeTeam(index, 'name', event.target.value)}
                      placeholder="e.g. Falcons"
                      maxLength={120}
                      required
                    />
                  </label>
                  <label>
                    Captain name
                    <input
                      value={team.captain}
                      onChange={(event) => changeTeam(index, 'captain', event.target.value)}
                      placeholder="e.g. Jordan Lee"
                      maxLength={120}
                      required
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>
        )}
        {step === 1 && (
          <div className="stack">
            <fieldset>
              <legend>Budget allocation</legend>
              <div className="choice-grid">
                {(['equal', 'custom'] as const).map((option) => (
                  <label key={option} className={`choice ${allocation === option ? 'selected' : ''}`}>
                    <input
                      name="allocation"
                      type="radio"
                      checked={allocation === option}
                      onChange={() => {
                        setAllocation(option);
                        if (option === 'custom')
                          setTeams((old) =>
                            old.map((team) => ({ ...team, budget: team.budget || equalBudget })),
                          );
                      }}
                    />
                    <strong>{option === 'equal' ? 'Equal budgets' : 'Custom budgets'}</strong>
                    <small>
                      {option === 'equal'
                        ? 'Give each team the same funds.'
                        : 'Set each team’s starting balance.'}
                    </small>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="short-field">
              Budget unit
              <Select
                aria-label="Budget unit"
                value={unit}
                onChange={(event) => setUnit(event.target.value as Config['unit'])}
              >
                {UNITS.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </Select>
            </label>
            {allocation === 'equal' ? (
              <label>
                Budget per team ({unit})
                <input
                  inputMode="decimal"
                  value={equalBudget}
                  onChange={(event) => setEqualBudget(event.target.value)}
                  required
                />
              </label>
            ) : (
              <div className="field-grid">
                {visibleTeams.map((team, index) => (
                  <label key={team.id}>
                    {team.name} budget ({unit})
                    <input
                      inputMode="decimal"
                      value={team.budget}
                      onChange={(event) => changeTeam(index, 'budget', event.target.value)}
                      required
                    />
                  </label>
                ))}
              </div>
            )}
            <div className="field-grid">
              <label>
                Base price ({unit})
                <input
                  inputMode="decimal"
                  value={base}
                  onChange={(event) => setBase(event.target.value)}
                  required
                />
              </label>
              <label>
                Bid increment ({unit})
                <input
                  inputMode="decimal"
                  value={increment}
                  onChange={(event) => setIncrement(event.target.value)}
                  required
                />
              </label>
            </div>
            <div className="field-grid">
              <label>
                Maximum players per team
                <input type="number" min={1} max={10000} value={maxPlayers} onChange={(event) => setMaxPlayers(event.target.value)} required />
              </label>
              <label>
                Bidding time per player (seconds)
                <input type="number" min={10} max={3600} value={timerSeconds} onChange={(event) => setTimerSeconds(event.target.value)} required />
              </label>
            </div>
          </div>
        )}
        {step === 2 && (
          <div className="stack">
            <label className="upload">
              <UploadCloud size={27} />
              <strong>
                {reading
                  ? 'Reading CSV…'
                  : fileName || (initial ? 'Replace player CSV' : 'Choose a CSV file')}
              </strong>
              <small>CSV with a header row · up to 4 MB</small>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => {
                  void importFile(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
            </label>
            {source && (
              <label>
                Player name column
                <Select
                  aria-label="Player name column"
                  value={column}
                  onChange={(event) => {
                    setColumn(event.target.value);
                    setOmitDuplicates(false);
                    setError('');
                  }}
                >
                  <option value="">Choose a column</option>
                  {source.headers.map((name, index) => (
                    <option key={index} value={index} disabled={!name}>
                      {name || `Column ${index + 1} (no header)`}
                      {name && source.headers.indexOf(name) !== source.headers.lastIndexOf(name)
                        ? ` · Column ${index + 1}`
                        : ''}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            {importError && <Notice message={importError} />}
            {imported && (
              <>
                <Notice
                  tone="neutral"
                  message={
                    imported.blanks
                      ? `${imported.blanks} blank ${imported.blanks === 1 ? 'name was' : 'names were'} skipped.`
                      : undefined
                  }
                />
                {imported.repeats.size > 0 && (
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={omitDuplicates}
                      onChange={(event) => setOmitDuplicates(event.target.checked)}
                    />{' '}
                    Remove repeated names ({imported.repeats.size}{' '}
                    {imported.repeats.size === 1 ? 'name' : 'names'} repeated)
                  </label>
                )}
              </>
            )}
            {(imported || currentPlayers.length > 0) && (
              <NameList players={currentPlayers} repeats={omitDuplicates ? undefined : imported?.repeats} />
            )}
          </div>
        )}
        {step === 3 && (
          <div className="stack">
            <dl className="summary-grid">
              <div>
                <dt>Room</dt>
                <dd>{title}</dd>
              </div>
              <div>
                <dt>Access</dt>
                <dd>
                  {visibility === 'private' ? <LockKeyhole size={16} /> : <Globe size={16} />}
                  {visibility === 'private' ? 'Private' : 'Public'}
                </dd>
              </div>
              <div>
                <dt>Allocation</dt>
                <dd>{allocation === 'equal' ? 'Equal budgets' : 'Custom budgets'}</dd>
              </div>
              <div>
                <dt>Unit</dt>
                <dd>{unit}</dd>
              </div>
              <div>
                <dt>Base price</dt>
                <dd>{formatMoney(parseMoney(base)!, unit)}</dd>
              </div>
              <div>
                <dt>Bid increment</dt>
                <dd>{formatMoney(parseMoney(increment)!, unit)}</dd>
              </div>
              <div><dt>Players per team</dt><dd>{maxPlayers}</dd></div>
              <div><dt>Time per player</dt><dd>{timerSeconds} seconds</dd></div>
            </dl>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Team</th>
                    <th>Captain</th>
                    <th>Starting budget</th>
                  </tr>
                </thead>
                <tbody>
                  {setup().teams.map((team) => (
                    <tr key={team.id}>
                      <td>{team.name}</td>
                      <td>{team.captain}</td>
                      <td>{formatMoney(team.budget, unit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Notice
              tone="neutral"
              message={
                setup().teams.some((team) => team.budget < setup().base)
                  ? 'At least one team has a starting budget below the opening bid.'
                  : undefined
              }
            />
            <NameList players={currentPlayers} />
            <p className="muted">Player order is shuffled when you confirm a new list.</p>
          </div>
        )}
        <Notice message={error} />
        <div className="form-actions">
          {step > 0 ? (
            <Button kind="secondary" type="button" onClick={() => navigate(step - 1)} disabled={busy}>
              Back
            </Button>
          ) : onCancel ? (
            <Button type="button" kind="secondary" onClick={onCancel}>
              Cancel editing
            </Button>
          ) : (
            <span />
          )}
          <Button busy={busy} disabled={reading} type="submit">
            {step === 3 ? 'Confirm setup' : 'Continue'}
            {step === 3 && <Check size={19} />}
          </Button>
        </div>
      </form>
    </div>
  );
}

function NameList({ players, repeats }: { players: PlayerSeed[]; repeats?: Set<string> }) {
  return (
    <section className="name-preview">
      <h3>
        {players.length} {players.length === 1 ? 'player' : 'players'}
      </h3>
      {players.length > 0 ? (
        <ul>
          {players.map((player, index) => (
            <li key={`${index}:${player.name}`}>
              {player.name}
              {(player.age !== null && player.age !== undefined || player.position) && (
                <small>{[player.age === null || player.age === undefined ? null : `Age ${player.age}`, player.position].filter(Boolean).join(' · ')}</small>
              )}
              {repeats?.has(player.name.toLowerCase()) && <small>Repeated name</small>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">This column contains no player names.</p>
      )}
    </section>
  );
}
