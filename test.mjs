import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compareRoutes } from './index.mjs';

const example = JSON.parse(readFileSync(new URL('./examples/synthetic.json', import.meta.url), 'utf8'));
function oneRound() {
  const data = structuredClone(example);
  data.rounds.length = 1;
  return data;
}

test('separates quoted estimates from verified outcomes and accounts for external costs', () => {
  const report = compareRoutes(example);
  assert.equal(report.source, 'synthetic');
  assert.equal(report.total, 4);
  assert.equal(report.quotes.matched, 2);
  assert.deepEqual(report.quotes.rows[1], { provider: 'route-b', totalNet: '200100000', delta: '100000',
    deltaBps: '5.0000', wins: 1, ties: 0, losses: 1 });
  assert.equal(report.settlements.matched, 1);
  assert.equal(report.settlements.rows[1].deltaBps, '-13.0065');
  assert.deepEqual(report.rounds[1].settlements.issues, [{ provider: 'route-b', reason: 'failed' }]);
  assert.equal(report.rounds[2].quotes.issues[0].reason, 'late');
  assert.equal(report.rounds[3].quotes.issues[0].reason, 'terms-mismatch');
});

test('decision boundaries admit equal receipt times and exclude expiry at the cutoff', () => {
  for (const [changes, reason] of [
    [{ expiresMs: 10000 }, 'expired'],
    [{ receivedMs: 10001 }, 'late'],
    [{ quotedMs: 7999 }, 'stale'],
    [{ quotedMs: 9029 }, 'time-skew'],
    [{ receivedMs: 9801 }, 'time-skew']
  ]) {
    const data = oneRound();
    Object.assign(data.rounds[0].samples[0], changes);
    const report = compareRoutes(data);
    assert.equal(report.rounds[0].quotes.issues[0].reason, reason);
    assert.equal(report.rounds[0].settlements, null);
    assert.deepEqual(report.quotes.rows, []);
  }
  const data = oneRound();
  for (const sample of data.rounds[0].samples) Object.assign(sample, { quotedMs: 8000, receivedMs: 10000 });
  assert.equal(compareRoutes(data).quotes.matched, 1);
});

test('different market, quantity, units, slippage or context prevents matching', () => {
  for (const change of [{ inputAsset: 'demo-a:ASSET-A' }, { outputAsset: 'else:asset-b' },
    { inputAmount: '1000000001' }, { outputDecimals: 8 }, { inputDecimals: 10 },
    { slippageBps: 51 }, { contextId: 'other' }]) {
    const data = oneRound();
    Object.assign(data.rounds[0].samples[1].terms, change);
    assert.equal(compareRoutes(data).quotes.matched, 0);
  }
});

test('missing providers stay visible and unmatched rows never pool across rounds', () => {
  const data = structuredClone(example);
  data.rounds.length = 2;
  data.rounds[0].samples.pop();
  data.rounds[1].samples.shift();
  const report = compareRoutes(data);
  assert.deepEqual(report.rounds.map(round => round.quotes.issues[0].provider), ['route-b', 'route-a']);
  assert.equal(report.quotes.matched, 0);
  assert.equal(report.settlements.matched, 0);
});

test('reordering samples cannot change the baseline or results', () => {
  const data = oneRound();
  const expected = compareRoutes(data);
  data.rounds[0].samples.reverse();
  assert.deepEqual(compareRoutes(data), expected);
  data.providers.push('route-c');
  assert.equal(compareRoutes(data).quotes.matched, 0);
});

test('omitted, pending, late, mismatched and unverified receipts cannot change quote scores', () => {
  const expected = compareRoutes(oneRound()).quotes;
  const receipt = oneRound().rounds[0].samples[1].settlement;
  for (const [settlement, reason] of [
    [undefined, 'missing'], [{ state: 'pending' }, 'pending'],
    [{ ...receipt, settledMs: 60001 }, 'after-cutoff'],
    [{ ...receipt, submittedMs: 9999 }, 'outside-submit-window'],
    [{ ...receipt, submittedMs: 10301 }, 'outside-submit-window'],
    [{ ...receipt, quoteId: 'other' }, 'wrong-quote'],
    [{ ...receipt, terms: { ...receipt.terms, inputAmount: '1' } }, 'terms-mismatch'],
    [{ ...receipt, verified: false }, 'unverified']
  ]) {
    const data = oneRound();
    data.rounds[0].samples[1].settlement = settlement;
    const report = compareRoutes(data);
    assert.deepEqual(report.quotes, expected);
    assert.equal(report.settlements.matched, 0);
    assert.equal(report.rounds[0].settlements.issues[0].reason, reason);
  }
});

test('shared quote IDs require provider evidence and cannot score swapped receipts', () => {
  const data = oneRound();
  const [a, b] = data.rounds[0].samples;
  const original = compareRoutes(data);
  b.quoteId = b.settlement.quoteId = a.quoteId;

  const ambiguous = compareRoutes(data);
  assert.deepEqual(ambiguous.quotes, original.quotes);
  assert.deepEqual(ambiguous.settlements.rows, []);
  assert.deepEqual(ambiguous.rounds[0].settlements.issues, [
    { provider: 'route-a', reason: 'ambiguous-quote' },
    { provider: 'route-b', reason: 'ambiguous-quote' }
  ]);
  a.settlement.provider = a.provider;
  b.settlement.provider = b.provider;
  assert.deepEqual(compareRoutes(data), original);

  [a.settlement, b.settlement] = [b.settlement, a.settlement];
  const swapped = compareRoutes(data);
  assert.deepEqual(swapped.quotes, original.quotes);
  assert.equal(swapped.settlements.matched, 0);
  assert.deepEqual(swapped.rounds[0].settlements.issues, [
    { provider: 'route-a', reason: 'wrong-provider' },
    { provider: 'route-b', reason: 'wrong-provider' }
  ]);
});

test('a provider collision in another round is detected in either order', () => {
  const data = structuredClone(example);
  const a = data.rounds[0].samples[0];
  data.rounds[1].samples[1].quoteId = a.quoteId;
  for (const rounds of [data.rounds, data.rounds.toReversed()]) {
    const report = compareRoutes({ ...data, rounds });
    assert.equal(report.quotes.matched, 2);
    assert.equal(report.settlements.matched, 0);
    assert.deepEqual(report.rounds.find(r => r.id === 'round-1').settlements.issues,
      [{ provider: a.provider, reason: 'ambiguous-quote' }]);
  }
  a.settlement.provider = a.provider;
  assert.equal(compareRoutes(data).settlements.matched, 1);
});

test('unique quote IDs still check any supplied provider', () => {
  const data = oneRound();
  const [a, b] = data.rounds[0].samples;
  a.settlement.provider = b.provider;
  assert.deepEqual(compareRoutes(data).rounds[0].settlements.issues,
    [{ provider: a.provider, reason: 'wrong-provider' }]);
  a.settlement.provider = '';
  assert.throws(() => compareRoutes(data), /identifier/);
});

test('handles one base unit above the safe integer range without losing the winner', () => {
  const data = oneRound();
  const [a, b] = data.rounds[0].samples;
  a.amountOut = '9007199254740992000';
  b.amountOut = '9007199254740992001';
  a.externalCost = b.externalCost = '0';
  const row = compareRoutes(data).quotes.rows[1];
  assert.equal(row.delta, '1');
  assert.equal(row.deltaBps, '0.0000');
  assert.equal(row.wins, 1);
});

test('rounds exact half units away from zero and withholds undefined percentages', () => {
  const data = oneRound();
  const [a, b] = data.rounds[0].samples;
  a.amountOut = '200000000';
  a.externalCost = b.externalCost = '0';
  b.amountOut = '199999999';
  assert.equal(compareRoutes(data).quotes.rows[1].deltaBps, '-0.0001');
  b.amountOut = '200000001';
  assert.equal(compareRoutes(data).quotes.rows[1].deltaBps, '0.0001');
  a.externalCost = a.amountOut;
  assert.equal(compareRoutes(data).quotes.rows[1].deltaBps, null);
});

test('rejects duplicate rounds, providers, quotes and receipts', () => {
  for (const mutate of [
    data => data.rounds.push(data.rounds[0]),
    data => data.providers.push(data.providers[0]),
    data => data.rounds[0].samples.push({ ...data.rounds[0].samples[1], quoteId: 'new', settlement: undefined }),
    data => { data.rounds[1].samples[0].quoteId = 'q-1-a'; },
    data => { data.rounds[1].samples[0].settlement.receiptId = 'demo-b:tx-1-a'; }
  ]) {
    const data = structuredClone(example);
    mutate(data);
    assert.throws(() => compareRoutes(data), /Duplicate|Repeated|unique providers/);
  }
});

test('invalid units, ambiguous asset IDs and impossible times fail closed', () => {
  for (const change of [{ amountOut: 1 }, { amountOut: '1e9' }, { externalCost: '-1' },
    { externalCost: '0.1' }, { amountOut: '01' }, { amountOut: '0' }, { quotedMs: 9500 },
    { receivedMs: Number.MAX_SAFE_INTEGER + 1 }, { unexpectedFee: '5' }]) {
    const data = oneRound();
    Object.assign(data.rounds[0].samples[0], change);
    assert.throws(() => compareRoutes(data), TypeError);
  }
  const data = oneRound();
  data.terms.inputAsset = 'SOL';
  assert.throws(() => compareRoutes(data), /chain-qualified/);
});

test('CLI emits a full parseable report and rejects malformed datasets', () => {
  const cli = file => execFileSync(process.execPath, ['cli.mjs', file, '--json'], {
    cwd: new URL('.', import.meta.url), encoding: 'utf8', stdio: 'pipe'
  });
  assert.deepEqual(JSON.parse(cli('examples/synthetic.json')), compareRoutes(example));
  assert.throws(() => cli('package.json'), error => error.status === 2);
});
