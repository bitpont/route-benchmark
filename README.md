# Bitpont Route Benchmark

Did the route with the better quote also deliver more after costs? Compare recorded exact-input quotes at the same decision point, then examine verified settlements separately.

The benchmark runs offline on Node.js 24 with no dependencies. It reads a local JSON file. A separate example can request a public quote when you explicitly pass `--live`. Neither tool signs or submits transactions.

## Use with Bitpont

[Compare SOL to USDC on Bitpont ↗](https://www.bitpont.com/swap/sol/usdc/?utm_source=github&utm_medium=readme&utm_campaign=route-benchmark) · [Partner integrations](https://www.bitpont.com/business/?utm_source=github&utm_medium=readme&utm_campaign=route-benchmark&utm_content=partner)

Review a fresh estimate, the fee asset and the minimum received. A quote alone cannot demonstrate execution quality.

The optional `node examples/bitpont.mjs --live` example requests one SOL to USDC quote using public data. It requires no wallet. Supply independently measured times and external costs before adding a sample to a benchmark.

The local analysis is free. [Route and network fees](https://www.bitpont.com/fees/) can apply when you transact. The links include this project’s campaign name and carry no receipt or wallet data.

## Offline demo

[**Download the interactive demo**](https://github.com/bitpont/route-benchmark/releases/download/v0.2.0/Bitpont-Route-Benchmark.html) and open the file in a browser. Change the cost of Route B and see when its better quote turns into a worse settlement. The example uses simulated routes and distinguishes matched quotes from completed trades.

[![The first synthetic round shows a better quote and a lower payout after costs](demo/preview.png)](https://github.com/bitpont/route-benchmark/releases/download/v0.2.0/Bitpont-Route-Benchmark.html)

The demo works offline. Run `node demo/build.mjs` to rebuild it or `node demo/build.mjs --check` to verify it against the library and fixtures.

## Run the synthetic example

```sh
node cli.mjs examples/synthetic.json
node cli.mjs examples/synthetic.json --json
node --test
```

The [fixture](examples/synthetic.json) uses invented providers, tokens and amounts. It illustrates the effect of matching rules and makes no claim about a real provider.

| Sample | Matched rounds | Route A net total | Route B net total | B relative to A |
| --- | ---: | ---: | ---: | ---: |
| Quotes | 2 of 4 | 200.000000 | 200.100000 | +5.0000 bps |
| Verified settlements | 1 of 2 | 99.950000 | 99.820000 | −13.0065 bps |

In the first round, B quoted 0.2 more after costs but delivered 0.13 less. In the second, B failed to settle. The remaining rounds contain a quote received one millisecond late and an output token on the wrong network. The report lists each exclusion. **The two rows cover different samples**, so subtracting their percentages would misstate slippage.

## Prepare a dataset

Start with the [JSON example](examples/synthetic.json) and the [TypeScript schema](index.d.mts). Use one file per exact input size, market and fee policy.

| Field | What to record |
| --- | --- |
| `source` | `synthetic` for a simulation or `observed` for your own recorded data |
| `providers` | All providers in the experiment, reference first |
| `terms` | Chain-qualified token IDs, decimals, exact input amount, slippage in bps and a shared context ID |
| `maxAgeMs`, `maxSkewMs` | Preselected freshness and synchronization limits in milliseconds |
| `asOfMs` | End of the observation window for settlement evidence |
| `rounds` | Every scheduled decision time, including rounds with missing quotes |

Register the provider set, comparison time, requested size, wallet assumptions and cost policy before collecting results. Define `contextId` to cover the same recipient, permissions, route restrictions, fee treatment and valuation method. Use stable aliases for private identifiers. Record the terms returned by each provider separately so mismatches remain detectable.

### Units and costs

All amounts are integer base-unit strings. For example, `"1000000"` represents one output token with six decimals. Use one clock for all integer millisecond timestamps.

- `amountOut` is the output after fees already deducted by the route. Use the expected amount for a quote and the actual credited amount for a finalized receipt.
- `externalCost` is the additional cost in output base units. Count gas and any separately charged fees exactly once. Convert using a consistent valuation available at the time of the observation. Document the conversion and rounding rule with the dataset.
- Use `"0"` only for a known zero cost. Omit a provider’s sample if a comparable quote is unavailable. Omit its settlement if evidence or actual costs are missing. Keep the round in the file.

### Matching rules

1. Each round has a unique ID and a fixed `decisionMs`. Provide at most one observation per provider. Reused provider quote IDs and duplicate receipt IDs fail validation. Keep the first response selected by your collection policy. The benchmark never searches later rounds for replacements.
2. Every provider must match all request terms exactly. A quote must satisfy `quotedMs ≤ receivedMs ≤ decisionMs < expiresMs` and be at most `maxAgeMs` old at the decision. Both the creation-time spread and receipt-time spread must be at most `maxSkewMs`.
3. Freeze the matched quote set. Only then evaluate settlements. A complete settlement round needs a verified, finalized receipt for each matching quote with the same terms and quote ID. Each submission must occur from the decision through `decisionMs + maxSkewMs`, before quote expiry. Settlement must follow or equal submission and fall within `asOfMs`.
4. Record failed or pending outcomes with `{"state":"failed"}` or `{"state":"pending"}` in the sample’s `settlement` field. The JSON report preserves exclusion reasons. Never infer a fill for a route that was only quoted.

Record the provider from the verified receipt in `settlement.provider` whenever possible. A different provider excludes the settlement with `wrong-provider`. Older receipts without this field still count when the quote ID belongs to one provider across the whole dataset.

For example, if Route A and Route B both use quote ID `42`, each finalized receipt for that ID needs its own provider identifier, even if the quotes appear in different rounds. A receipt without that evidence is excluded with `ambiguous-quote`. The quote comparison stays intact. If you cannot verify which provider issued a receipt, leave it out.

## Read the score

```text
net output = amountOut − externalCost
delta bps  = 10,000 × (sum of provider net − sum of reference net) / sum of reference net
```

The comparison uses exact integer arithmetic. It rounds the final ratio to four decimal places, with ties away from zero. A nonpositive reference total yields `null` for the percentage. Wins, ties and losses use each round’s unrounded net output. All net arrays follow the declared provider order.

Only complete, matched rounds enter a total. A failed route can therefore improve its apparent settlement score by dropping out. Read the exclusions alongside the result. Single-provider fills cannot establish what an unexecuted alternative would have delivered. The tool trusts the caller’s timestamps, verification flags and valuations. It cannot detect omitted rounds or retroactively selected inputs.

The CLI exits with 0 for at least one matched quote round, 1 for no matched quotes and 2 for a usage or validation error. An empty settlement sample has no score.

## Use the module

```js
import { readFileSync } from 'node:fs';
import { compareRoutes } from './index.mjs';

const data = JSON.parse(readFileSync('examples/synthetic.json', 'utf8'));
const report = compareRoutes(data);
console.table(report.quotes.rows);
console.table(report.settlements.rows);
```

[Comparison code](index.mjs) · [Tests](test.mjs) · [MIT license](LICENSE)

[Contribute](CONTRIBUTING.md) · [Security](SECURITY.md)
