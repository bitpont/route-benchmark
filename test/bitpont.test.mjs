import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../examples/bitpont.mjs';

const params = {
  inputMint: 'So11111111111111111111111111111111111111112',
  outputMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  amount: '1000000000',
  slippageBps: 50
};
const fee = { mint: params.outputMint, amount: '400040', side: 'output', amountSource: 'provider' };
const data = { ...params, submitted: false, outAmount: '100010000', minOut: '99509950', fee, feeReady: true };
const envelope = { requestId: 'private-id', state: 'available', data, workspace: 'private-workspace' };
const quote = changes => run(['--live'], async () => Response.json({ ...envelope, data: { ...data, ...changes } }));

test('only an explicit standalone --live flag enables the network', async () => {
  let calls = 0;
  const request = () => { calls++; };
  assert.match(await run([], request), /--live/);
  assert.match(await run(['--help'], request), /--live/);
  for (const args of [['--wallet'], ['--live', '--live'], ['--live', 'https://other.invalid']]) {
    await assert.rejects(run(args, request), /--live/);
  }
  assert.equal(calls, 0);
});

test('exactly one fixed quote call, no credentials or redirects, no response metadata printed', async () => {
  const calls = [];
  const output = await run(['--live'], async (url, init) => {
    calls.push({ url, init });
    return Response.json(envelope, { headers: { 'x-private-id': 'header-secret' } });
  });
  assert.equal(calls.length, 1);
  const { url, init } = calls[0];
  assert.equal(url, 'https://www.bitpont.com/api/v1/agent/swap/solana/quote');
  assert.equal(init.method, 'POST');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.redirect, 'error');
  assert.deepEqual(init.headers, { 'content-type': 'application/json' });
  assert.deepEqual(JSON.parse(init.body), params);
  assert.ok(init.signal instanceof AbortSignal);
  assert.match(output, /100\.010000 USDC \(100010000 base units\)/);
  assert.match(output, /minOut +99\.509950 USDC/);
  assert.match(output, /0\.400040 USDC \(400040 base units\)/);
  assert.match(output, /output side, provider, collection ready/);
  assert.match(output, /Bitpont fee may apply/);
  assert.doesNotMatch(output, /private-id|private-workspace|header-secret/);
  assert.equal(output.split('\n').at(-1),
    'https://www.bitpont.com/swap/sol/usdc/?utm_source=github&utm_medium=example&utm_campaign=route-benchmark');
});

test('input-side amounts preserve lamports and unconfirmed collection status', async () => {
  const output = await quote({ feeReady: false, fee: {
    mint: params.inputMint, amount: '1', side: 'input', amountSource: 'input-estimate'
  } });
  assert.match(output, /0\.000000001 SOL \(1 base units\)/);
  assert.match(output, /input side, input-estimate, collection not ready/);
});

test('rejects unusable envelopes and altered trade terms', async () => {
  for (const changes of [{ requestId: '' }, { state: 'partial' }, { state: 'stale' }, { state: null },
    { state: 'unavailable' }, { error: 'private-service-message' }, { data: null }]) {
    await assert.rejects(run(['--live'], async () => Response.json({ ...envelope, ...changes })), /unsubmitted/);
  }
  for (const changes of [{ submitted: true }, { submitted: null }, { inputMint: 'fake' },
    { outputMint: 'fake' }, { amount: '100' }, { slippageBps: 51 }]) {
    await assert.rejects(quote(changes));
  }
});

test('checks exact integer output, minimum and fee information', async () => {
  for (const changes of [{ minOut: '0' }, { minOut: '100010001' }, { outAmount: '1e9' },
    { outAmount: '18446744073709551616' }, { minOut: 1 }, { feeReady: 1 }, { fee: null },
    { fee: { ...fee, amount: '-1' } }, { fee: { ...fee, amount: '01' } },
    { fee: { ...fee, mint: params.inputMint } }, { fee: { ...fee, side: 'other' } },
    { fee: { ...fee, amountSource: 'other' } }]) {
    await assert.rejects(quote(changes));
  }
});

test('malformed bodies, redirects and network errors stop after one attempt without leaking details', async () => {
  const json = { headers: { 'content-type': 'application/json' } };
  for (const response of [
    () => new Response('private-service-message', json),
    () => new Response(JSON.stringify(envelope)),
    () => new Response(' '.repeat(65537) + JSON.stringify(envelope), json),
    () => Response.redirect('https://other.invalid', 307),
    () => Response.json(envelope, { status: 429 }),
    () => Response.json(envelope, { status: 503 }),
    () => { throw new Error('private-service-message'); }
  ]) {
    let calls = 0;
    await assert.rejects(run(['--live'], async () => {
      calls++;
      return response();
    }), error => /No retry/.test(error.message) && !error.message.includes('private-service-message'));
    assert.equal(calls, 1);
  }
});
