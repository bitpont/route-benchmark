#!/usr/bin/env node
// One optional read-only observation. This example never feeds the matched benchmark.
import { pathToFileURL } from 'node:url';

const endpoint = 'https://www.bitpont.com/api/v1/agent/swap/solana/quote';
const review = 'https://www.bitpont.com/swap/sol/usdc/?utm_source=github&utm_medium=example&utm_campaign=route-benchmark';
const params = {
  inputMint: 'So11111111111111111111111111111111111111112',
  outputMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  amount: '1000000000',
  slippageBps: 50
};
const usage = 'Run node examples/bitpont.mjs --live to request one public 1 SOL → USDC estimate (50 bps slippage).';
const maxBytes = 65536;

function units(value, decimals) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,19})$/.test(value) ||
      BigInt(value) > 18446744073709551615n) throw new Error('Invalid base-unit amount.');
  const padded = value.padStart(decimals + 1, '0');
  return padded.slice(0, -decimals) + '.' + padded.slice(-decimals);
}

async function readJson(response) {
  if (response.status !== 200 || response.redirected) {
    await response.body?.cancel();
    throw new Error(`Quote request rejected (HTTP ${response.status}).`);
  }
  if (!response.body || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel();
    throw new Error('Expected a JSON quote response.');
  }
  let length = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    if (length > maxBytes) throw new Error('Oversized quote response.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new Error('Invalid quote JSON.');
  }
}

function formatQuote(result) {
  if (result?.error || typeof result?.requestId !== 'string' || !result.requestId.trim() ||
      result.state !== 'available' || result.data?.submitted !== false) {
    throw new Error('Expected an available, unsubmitted quote.');
  }
  const data = result.data;
  if (Object.entries(params).some(([key, value]) => data[key] !== value)) {
    throw new Error('Unexpected quote pair, size or slippage.');
  }
  const out = units(data.outAmount, 6);
  const minimum = units(data.minOut, 6);
  if (data.minOut === '0' || BigInt(data.minOut) > BigInt(data.outAmount)) {
    throw new Error('Invalid quote minimum.');
  }
  const fee = data.fee;
  if (typeof data.feeReady !== 'boolean' || !['input', 'output'].includes(fee?.side) ||
      !['provider', 'input-estimate', 'output-estimate'].includes(fee.amountSource) ||
      fee.mint !== (fee.side === 'input' ? params.inputMint : params.outputMint)) {
    throw new Error('Invalid quote fee details.');
  }
  const inputFee = fee.side === 'input';
  const feeAmount = units(fee.amount, inputFee ? 9 : 6);
  return [
    'Bitpont public quote   1 SOL → USDC   50 bps slippage',
    `Estimated output   ${out} USDC (${data.outAmount} base units)`,
    `minOut             ${minimum} USDC (${data.minOut} base units)`,
    `Reported fee       ${feeAmount} ${inputFee ? 'SOL' : 'USDC'} (${fee.amount} base units)`,
    `Fee details        ${fee.side} side, ${fee.amountSource}, collection ${data.feeReady ? 'ready' : 'not ready'}`,
    '',
    'This is one estimate. No transaction was prepared or submitted.',
    'A Bitpont fee may apply if you trade. The reported fee is shown separately.',
    'Check the current quote, fee and network costs before approving any swap.',
    review
  ].join('\n');
}

export async function run(args, request = globalThis.fetch) {
  if (!args.length || (args.length === 1 && args[0] === '--help')) return usage;
  if (args.length !== 1 || args[0] !== '--live') throw new Error(usage);
  let result;
  try {
    const response = await request(endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(10000),
      body: JSON.stringify(params)
    });
    result = await readJson(response);
  } catch {
    throw new Error('Public quote unavailable or unreadable. No retry attempted.');
  }
  return formatQuote(result);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await run(process.argv.slice(2)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
