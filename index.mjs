const termKeys = ['inputAsset', 'inputDecimals', 'inputAmount', 'outputAsset',
  'outputDecimals', 'slippageBps', 'contextId'];

function check(condition, message) {
  if (!condition) throw new TypeError(message);
}

function shape(value, keys, label) {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    keys.every(key => Object.hasOwn(value, key)) && Object.keys(value).length === keys.length,
    `Invalid ${label}. Expected ${keys.join(', ')}.`);
}

function identifier(value) {
  check(typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_:.\-/]{0,255}$/.test(value),
    'Use a nonempty identifier without whitespace.');
  return value;
}

function integer(value, max = Number.MAX_SAFE_INTEGER) {
  check(Number.isSafeInteger(value) && value >= 0 && value <= max, 'Invalid integer or time bound.');
}

function units(value, zeroAllowed = false) {
  check(typeof value === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(value) &&
    (zeroAllowed || value !== '0'), 'Use integer base-unit strings without leading zeros.');
  return BigInt(value);
}

function validateTerms(terms) {
  shape(terms, termKeys, 'terms');
  for (const asset of [terms.inputAsset, terms.outputAsset]) {
    check(/^[^:]+:.+$/.test(identifier(asset)), 'Use chain-qualified asset IDs.');
  }
  check(terms.inputAsset !== terms.outputAsset, 'Expected distinct assets.');
  integer(terms.inputDecimals, 36);
  integer(terms.outputDecimals, 36);
  integer(terms.slippageBps, 9999);
  units(terms.inputAmount);
  identifier(terms.contextId);
}

function sameTerms(left, right) {
  return termKeys.every(key => left[key] === right[key]);
}

function validateSample(sample, quoteProviders, receiptIds) {
  const keys = ['provider', 'quoteId', 'terms', 'quotedMs', 'receivedMs', 'expiresMs', 'amountOut', 'externalCost'];
  if (Object.hasOwn(sample, 'settlement')) keys.push('settlement');
  shape(sample, keys, 'quote');
  identifier(sample.provider);
  const owners = quoteProviders.get(identifier(sample.quoteId)) ?? new Set();
  check(!owners.has(sample.provider), 'Repeated provider quote ID.');
  owners.add(sample.provider);
  quoteProviders.set(sample.quoteId, owners);
  validateTerms(sample.terms);
  for (const key of ['quotedMs', 'receivedMs', 'expiresMs']) integer(sample[key]);
  check(sample.quotedMs <= sample.receivedMs, 'Quote received before creation.');
  units(sample.amountOut);
  units(sample.externalCost, true);

  const receipt = sample.settlement;
  if (receipt === undefined) return;
  if (receipt?.state === 'pending' || receipt?.state === 'failed') {
    shape(receipt, ['state'], 'unsettled observation');
    return;
  }
  const receiptKeys = ['state', 'verified', 'quoteId', 'receiptId', 'terms', 'submittedMs', 'settledMs',
    'amountOut', 'externalCost'];
  if (Object.hasOwn(receipt, 'provider')) {
    identifier(receipt.provider);
    receiptKeys.push('provider');
  }
  shape(receipt, receiptKeys, 'settlement');
  check(receipt.state === 'finalized' && typeof receipt.verified === 'boolean', 'Invalid settlement state.');
  identifier(receipt.quoteId);
  check(!receiptIds.has(identifier(receipt.receiptId)), 'Repeated receipt ID.');
  receiptIds.add(receipt.receiptId);
  validateTerms(receipt.terms);
  integer(receipt.submittedMs);
  integer(receipt.settledMs);
  check(receipt.settledMs >= receipt.submittedMs, 'Settlement predates submission.');
  units(receipt.amountOut, true);
  units(receipt.externalCost, true);
}

function quoteIssue(sample, at, config) {
  if (!sample) return 'missing';
  if (!sameTerms(sample.terms, config.terms)) return 'terms-mismatch';
  if (sample.receivedMs > at) return 'late';
  if (sample.expiresMs <= at) return 'expired';
  if (at - sample.quotedMs > config.maxAgeMs) return 'stale';
  return null;
}

function settlementIssue(sample, at, config, quoteProviders) {
  const receipt = sample.settlement;
  if (!receipt) return 'missing';
  if (receipt.state !== 'finalized') return receipt.state;
  if (!receipt.verified) return 'unverified';
  if (receipt.quoteId !== sample.quoteId) return 'wrong-quote';
  if (Object.hasOwn(receipt, 'provider')) {
    if (receipt.provider !== sample.provider) return 'wrong-provider';
  } else if (quoteProviders.get(sample.quoteId).size > 1) {
    return 'ambiguous-quote';
  }
  if (!sameTerms(receipt.terms, config.terms)) return 'terms-mismatch';
  if (receipt.submittedMs < at || receipt.submittedMs - at > config.maxSkewMs ||
      receipt.submittedMs >= sample.expiresMs) return 'outside-submit-window';
  if (receipt.settledMs > config.asOfMs) return 'after-cutoff';
  return null;
}

function spread(samples, key) {
  const times = samples.map(sample => sample[key]);
  return Math.max(...times) - Math.min(...times);
}

function match(samples, config, at, settled, quoteProviders) {
  const issues = [];
  for (const [i, sample] of samples.entries()) {
    const reason = settled ? settlementIssue(sample, at, config, quoteProviders) : quoteIssue(sample, at, config);
    if (reason) issues.push({ provider: config.providers[i], reason });
  }
  if (!settled && !issues.length &&
      (spread(samples, 'quotedMs') > config.maxSkewMs || spread(samples, 'receivedMs') > config.maxSkewMs)) {
    issues.push({ provider: null, reason: 'time-skew' });
  }
  if (issues.length) return { matched: false, issues };
  const net = samples.map(sample => {
    const row = settled ? sample.settlement : sample;
    return (BigInt(row.amountOut) - BigInt(row.externalCost)).toString();
  });
  return { matched: true, net };
}

// Keep ratios as integers until the final rounding step. One basis point is
// 1/10,000 of the reference. Round to four decimal places, ties away from zero.
function bps(delta, reference) {
  if (reference <= 0n) return null;
  const abs = delta < 0n ? -delta : delta;
  const scaled = (abs * 100000000n + reference / 2n) / reference;
  const sign = delta < 0n && scaled !== 0n ? '-' : '';
  return sign + scaled / 10000n + '.' + String(scaled % 10000n).padStart(4, '0');
}

function summarize(rounds, providers, key) {
  const matches = rounds.map(round => round[key]).filter(entry => entry?.matched);
  const totals = providers.map((_, i) => matches.reduce((sum, row) => sum + BigInt(row.net[i]), 0n));
  const rows = matches.length ? providers.map((provider, i) => {
    const delta = totals[i] - totals[0];
    const wins = matches.filter(row => BigInt(row.net[i]) > BigInt(row.net[0])).length;
    const ties = matches.filter(row => row.net[i] === row.net[0]).length;
    return { provider, totalNet: totals[i].toString(), delta: delta.toString(),
      deltaBps: bps(delta, totals[0]), wins, ties, losses: matches.length - wins - ties };
  }) : [];
  return { matched: matches.length, rows };
}

export function compareRoutes(config) {
  shape(config, ['source', 'asOfMs', 'providers', 'terms', 'maxAgeMs', 'maxSkewMs', 'rounds'], 'dataset');
  const { providers, terms, asOfMs, maxAgeMs, maxSkewMs } = config;
  check(['synthetic', 'observed'].includes(config.source), 'Label the source synthetic or observed.');
  check(Array.isArray(providers) && providers.length >= 2 && providers.length <= 100 &&
    new Set(providers).size === providers.length, 'Expected 2–100 unique providers.');
  providers.forEach(identifier);
  validateTerms(terms);
  for (const value of [asOfMs, maxAgeMs, maxSkewMs]) integer(value);
  check(Array.isArray(config.rounds) && config.rounds.length > 0, 'Expected at least one round.');
  // Index every provider before scoring. A later round can reuse another provider's quote ID.
  const ids = new Set(), quoteProviders = new Map(), receiptIds = new Set();
  const validated = config.rounds.map(round => {
    shape(round, ['id', 'decisionMs', 'samples'], 'round');
    const { id, decisionMs, samples } = round;
    integer(decisionMs, asOfMs);
    check(!ids.has(identifier(id)), 'Duplicate round ID.');
    ids.add(id);
    check(Array.isArray(samples), 'Expected a sample array.');
    const byProvider = new Map();
    for (const sample of samples) {
      validateSample(sample, quoteProviders, receiptIds);
      check(providers.includes(sample.provider), 'Undeclared provider.');
      check(!byProvider.has(sample.provider), 'Duplicate provider in a round.');
      byProvider.set(sample.provider, sample);
    }
    return { id, decisionMs, ordered: providers.map(provider => byProvider.get(provider)) };
  });
  const rounds = validated.map(({ id, decisionMs, ordered }) => {
    // Missing or ambiguous receipts never change the quoted cohort.
    const quotes = match(ordered, config, decisionMs, false);
    const settlements = quotes.matched ? match(ordered, config, decisionMs, true, quoteProviders) : null;
    return { id, decisionMs, quotes, settlements };
  });
  return {
    source: config.source, asOfMs, maxAgeMs, maxSkewMs, terms: { ...terms },
    providers: [...providers], baseline: providers[0], total: rounds.length,
    quotes: summarize(rounds, providers, 'quotes'),
    settlements: summarize(rounds, providers, 'settlements'), rounds
  };
}
