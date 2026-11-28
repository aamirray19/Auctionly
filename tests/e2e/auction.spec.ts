import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const adminPassword = 'test-only-auction-password';

async function authenticate(page: Page, email: string, register = false) {
  if (register) await page.getByRole('button', { name: 'Create an admin account', exact: true }).click();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(adminPassword);
  await page.getByRole('button', { name: register ? 'Create account' : 'Sign in', exact: true }).click();
}

test('a private hybrid auction runs from setup through CSV export and admin recovery', async ({
  page: admin,
  browser,
  baseURL,
}) => {
  const email = `auction-${randomUUID()}@example.test`;
  await admin.goto('/');
  await expect(admin.getByRole('heading', { name: 'Run your next player auction.' })).toBeVisible();
  if (process.env.AUCTIONLY_CAPTURE_VISUALS) await admin.screenshot({ path: '.auctionly/home.png' });
  await admin.getByRole('link', { name: 'Create an auction' }).click();
  await authenticate(admin, email, true);
  await admin.getByLabel('Room name').fill('Sunday League Auction');
  await admin.getByRole('radio', { name: /Private/ }).check();
  await admin.getByRole('button', { name: 'Create room' }).click();

  await admin.getByLabel('Team name', { exact: true }).nth(0).fill('Falcons');
  await admin.getByLabel('Captain name', { exact: true }).nth(0).fill('Jordan');
  await admin.getByLabel('Team name', { exact: true }).nth(1).fill('Titans');
  await admin.getByLabel('Captain name', { exact: true }).nth(1).fill('Casey');
  await admin.getByRole('button', { name: 'Continue', exact: true }).click();
  await admin.getByRole('radio', { name: /Custom budgets/ }).check();
  await admin.getByLabel('Falcons budget (Cr)').fill('10');
  await admin.getByLabel('Titans budget (Cr)').fill('8');
  await admin.getByLabel('Bidding time per player (seconds)').fill('300');
  await admin.getByRole('button', { name: 'Continue', exact: true }).click();
  await admin.locator('input[type=file]').setInputFiles({
    name: 'players.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Name,Age,Position,Notes\nAlex,19,Keeper,Ignored note\n,,,Blank\nSam,20,Defence,Other\nRobin,21,Midfield,Other\n'),
  });
  await expect(admin.getByText('1 blank name was skipped.')).toBeVisible();
  await expect(admin.getByText('Ignored note')).toHaveCount(0);
  await admin.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(admin.getByRole('heading', { name: '3 players' })).toBeVisible();
  await admin.getByRole('button', { name: 'Confirm setup' }).click();
  await expect(admin.getByRole('heading', { name: 'Auction lobby' })).toBeVisible();
  await admin.getByRole('button', { name: 'Captain codes', exact: true }).click();
  const falconsCode = await admin.getByLabel('Team code for Falcons').inputValue();
  const titansCode = await admin.getByLabel('Team code for Titans').inputValue();
  expect(titansCode).not.toBe(falconsCode);
  await admin.getByRole('button', { name: 'Done' }).click();

  await admin.getByRole('button', { name: 'Schedule a time' }).click();
  await admin.getByLabel('Time zone').selectOption('UTC');
  await admin
    .getByLabel('Date and local time')
    .fill(new Date(Date.now() + 86_400_000).toISOString().slice(0, 16));
  await admin.getByRole('button', { name: 'Save time' }).click();
  await expect(admin.getByText('Scheduled time saved.')).toBeVisible();
  await expect(admin.getByRole('heading', { name: 'Auction lobby' })).toBeVisible();

  const roomUrl = admin.url();
  await admin.getByRole('button', { name: 'Share room' }).click();
  const code = await admin.getByLabel('Room code').inputValue();
  await admin.getByRole('button', { name: 'Done' }).click();

  const remoteContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const remote = await remoteContext.newPage();
  await remote.goto(roomUrl);
  await expect(remote.getByRole('heading', { name: 'Private auction' })).toBeVisible();
  await remote.getByLabel('Room code').fill(code === '000000' ? '111111' : '000000');
  await remote.getByRole('button', { name: 'Join room', exact: true }).click();
  await expect(remote.getByRole('main').getByRole('alert')).toHaveText(/incorrect/);
  await remote.getByLabel('Room code').fill(code);
  await remote.getByRole('button', { name: 'Join room', exact: true }).click();
  await remote.getByLabel('Team', { exact: true }).selectOption({ label: 'Titans · Casey' });
  await expect(remote.getByRole('button', { name: 'Captain codes', exact: true })).toHaveCount(0);
  await remote.getByLabel('Team code', { exact: true }).fill(falconsCode);
  await remote.getByRole('button', { name: 'Request team' }).click();
  await expect(remote.getByRole('main').getByRole('alert')).toHaveText(/does not match the selected team/);
  await expect(admin.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);
  await remote.getByLabel('Team code', { exact: true }).fill(titansCode.toLowerCase());
  await remote.getByRole('button', { name: 'Request team' }).click();
  await admin.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(remote.getByRole('heading', { name: 'Captain waiting room' })).toBeVisible();
  await remote.reload();
  await expect(remote.getByRole('heading', { name: 'Captain waiting room' })).toBeVisible();

  const falconsContext = await browser.newContext();
  const falcons = await falconsContext.newPage();
  await falcons.goto(roomUrl);
  await falcons.getByLabel('Room code').fill(code);
  await falcons.getByRole('button', { name: 'Join room', exact: true }).click();
  await falcons.getByLabel('Team', { exact: true }).selectOption({ label: 'Falcons · Jordan' });
  await falcons.getByLabel('Team code', { exact: true }).fill(falconsCode);
  await falcons.getByRole('button', { name: 'Request team' }).click();
  await admin.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(falcons.getByRole('heading', { name: 'Captain waiting room' })).toBeVisible();
  await expect(falcons).toHaveURL(/\/waiting$/);
  for (const name of ['Alex', 'Sam', 'Robin'])
    await expect(falcons.getByText(name, { exact: true })).toHaveCount(0);

  await admin.getByRole('button', { name: 'Start now' }).click();
  const current = admin.getByRole('region', { name: 'Current player' });
  await expect(current.getByRole('timer')).toContainText('remaining');
  await expect(current.getByText(/Age \d+/)).toBeVisible();
  const first = await current.getByRole('heading').innerText();
  if (process.env.AUCTIONLY_CAPTURE_VISUALS) await admin.screenshot({ path: '.auctionly/live.png' });
  await admin.getByLabel('Bidding team').selectOption({ label: 'Falcons' });
  await admin.getByRole('button', { name: 'Record 1 Cr' }).click();
  await expect(remote.getByRole('button', { name: 'Bid 1.5 Cr' })).toBeEnabled();
  await expect(remote.getByText('Maximum bid for this player: 7 Cr')).toBeVisible();
  await admin.getByRole('button', { name: 'Pause auction' }).click();
  await expect(remote.getByRole('button', { name: 'Bid 1.5 Cr' })).toBeDisabled();
  await admin.getByRole('button', { name: 'Resume auction' }).click();
  await remote.getByRole('button', { name: 'Bid 1.5 Cr' }).click();
  await expect(admin.getByText('Online captain', { exact: true })).toBeVisible();
  await expect(admin.getByRole('button', { name: 'Mark unsold' })).toHaveCount(0);
  await admin.getByRole('button', { name: 'Mark sold' }).click();
  await admin.getByRole('button', { name: 'Confirm sold' }).click();
  await expect(remote.locator('.captain-roster')).toContainText(first);
  await expect(current.getByText('Sold to Titans')).toBeVisible();
  await expect(admin.getByText('6.5 Cr', { exact: true })).toBeVisible();
  await admin.getByRole('button', { name: 'Next player' }).click();

  await admin.getByRole('button', { name: 'Mark unsold' }).click();
  await admin.getByRole('button', { name: 'Confirm unsold' }).click();
  await admin.getByRole('button', { name: 'Next player' }).click();
  await admin.getByLabel('Bidding team').selectOption({ label: 'Falcons' });
  await admin.getByRole('button', { name: 'Record 1 Cr' }).click();
  await admin.getByRole('button', { name: 'Mark sold' }).click();
  await admin.getByRole('button', { name: 'Confirm sold' }).click();
  await admin.getByRole('button', { name: 'Finish round 1' }).click();
  await expect(admin.getByText('Round 2')).toBeVisible();
  await admin.getByLabel('Bidding team').selectOption({ label: 'Titans' });
  await admin.getByRole('button', { name: 'Record 1 Cr' }).click();
  await admin.getByRole('button', { name: 'Mark sold' }).click();
  await admin.getByRole('button', { name: 'Confirm sold' }).click();
  await admin.getByRole('button', { name: 'Finish round 2' }).click();
  await expect(admin.getByRole('heading', { name: 'Review final results' })).toBeVisible();
  await expect(remote.getByRole('heading', { name: 'The admin is reviewing results' })).toBeVisible();
  await admin.getByRole('button', { name: 'Publish results' }).click();
  await admin.getByRole('button', { name: 'Confirm and publish' }).click();
  await expect(remote.getByRole('heading', { name: 'Auction results' })).toBeVisible();
  expect(await remote.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const download = remote.waitForEvent('download');
  await remote.getByRole('button', { name: 'Download CSV' }).click();
  const csv = await readFile(await (await download).path(), 'utf8');
  expect(csv).toContain('Team,Falcons,Jordan');
  const details: Record<string, [number, string]> = { Alex: [19, 'Keeper'], Sam: [20, 'Defence'], Robin: [21, 'Midfield'] };
  expect(csv).toContain(`Player,Titans,Casey,${first},${details[first][0]},${details[first][1]},Sold,1.5,1`);

  await remote.goto(`${baseURL}/admin`);
  await remote.getByLabel('Email address').fill(email);
  await remote.getByLabel('Password').fill('incorrect-password');
  await remote.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(remote.getByRole('main').getByRole('alert')).toHaveText('The email or password is incorrect.');
  await authenticate(remote, email);
  await expect(remote.getByRole('link', { name: /Sunday League Auction/ })).toBeVisible();
  await remoteContext.close();
  await falconsContext.close();
});

test('a public room resolves concurrent bids and retried sales through its API', async ({
  page: admin,
  browser,
  baseURL,
}) => {
  await admin.goto('/admin');
  const email = `race-${randomUUID()}@example.test`;
  await authenticate(admin, email, true);
  await expect(admin.getByRole('heading', { name: 'My rooms' })).toBeVisible();
  const endpoint = `${baseURL}/api/auction`;
  const duplicate = await admin.request.post(endpoint, {
    data: { kind: 'signUp', email, password: 'a-different-test-password' },
  });
  expect(duplicate.status()).toBe(409);
  const id = randomUUID();
  const team = randomUUID();
  const other = randomUUID();
  const action = (value: object, requestId = randomUUID()) => ({
    kind: 'action',
    roomId: id,
    requestId,
    action: value,
  });
  const created = await admin.request.post(endpoint, {
    data: { kind: 'create', requestId: id, title: 'Open league', visibility: 'public' },
  });
  expect(created.status()).toBe(201);
  const configured = await admin.request.post(endpoint, {
    data: action({
      type: 'configure',
      config: {
        teams: [
          { id: team, name: 'Hawks', captain: 'Jamie', budget: 25_000 },
          { id: other, name: 'Ravens', captain: 'Avery', budget: 25_000 },
        ],
        allocation: 'equal',
        unit: 'Units',
        base: 10_000,
        increment: 5_000,
        maxPlayers: 1,
        timerSeconds: 300,
        names: ['Only Player'],
      },
    }),
  });
  expect(configured.status()).toBe(200);
  const { captainCodes } = await configured.json();
  expect(captainCodes[other]).toMatch(/^[0-9A-Z]{10}$/);

  const remote = await browser.newPage();
  await remote.goto(baseURL!);
  await remote.getByRole('main').getByRole('button', { name: 'Join a room' }).click();
  await remote.getByLabel('Room link or ID').fill(`${baseURL}/room/${id}`);
  await remote.getByRole('button', { name: 'Open room' }).click();
  await expect(remote.getByRole('heading', { name: 'Auction lobby' })).toBeVisible();
  const guestSnapshot = await remote.request.get(`${endpoint}?room=${id}`);
  expect(await guestSnapshot.json()).toMatchObject({ captainCodes: null });
  const missingCode = await remote.request.post(endpoint, {
    data: action({ type: 'requestTeam', teamId: other }),
  });
  expect(missingCode.status()).toBe(422);
  const wrongTeam = await remote.request.post(endpoint, {
    data: action({ type: 'requestTeam', teamId: other, captainCode: captainCodes[team] }),
  });
  expect(wrongTeam.status()).toBe(403);
  const requested = await remote.request.post(endpoint, {
    data: action({ type: 'requestTeam', teamId: other, captainCode: captainCodes[other] }),
  });
  expect(requested.status()).toBe(200);
  const {
    room: { request },
  } = await requested.json();
  const approved = await admin.request.post(endpoint, {
    data: action({ type: 'decideRequest', actorId: request.actorId, decision: 'approve' }),
  });
  expect(approved.status()).toBe(200);
  const teamCaptain = await browser.newPage();
  await teamCaptain.goto(`${baseURL}/room/${id}`);
  const teamRequested = await teamCaptain.request.post(endpoint, {
    data: action({ type: 'requestTeam', teamId: team, captainCode: captainCodes[team] }),
  });
  expect(teamRequested.status()).toBe(200);
  const teamRequest = (await teamRequested.json()).room.request;
  const teamApproved = await admin.request.post(endpoint, {
    data: action({ type: 'decideRequest', actorId: teamRequest.actorId, decision: 'approve' }),
  });
  expect(teamApproved.status()).toBe(200);
  const started = await admin.request.post(endpoint, { data: action({ type: 'start' }) });
  expect(started.status()).toBe(200);
  const {
    room: { current },
  } = await started.json();

  const bids = await Promise.all([
    admin.request.post(endpoint, {
      data: action({ type: 'bid', lotKey: current.key, teamId: team, amount: 10_000 }),
    }),
    remote.request.post(endpoint, {
      data: action({ type: 'bid', lotKey: current.key, teamId: other, amount: 10_000 }),
    }),
  ]);
  expect(bids.map((bid) => bid.status()).sort()).toEqual([200, 409]);
  const sale = action({ type: 'sold', lotKey: current.key, bidNumber: 1 });
  const receipts = await Promise.all([
    admin.request.post(endpoint, { data: sale }),
    admin.request.post(endpoint, { data: sale }),
  ]);
  expect(receipts.map((receipt) => receipt.status())).toEqual([200, 200]);
  const { room } = await receipts[0].json();
  expect(room.teams.map((item: { remaining: number }) => item.remaining).sort()).toEqual([15_000, 25_000]);
  await remote.close();
  await teamCaptain.close();
});
