#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { compareRoutes } from './index.mjs';

function displayUnits(value, decimals) {
  if (!decimals) return value;
  const digits = value.replace(/^-/, '').padStart(decimals + 1, '0');
  return (value.startsWith('-') ? '-' : '') + digits.slice(0, -decimals) + '.' + digits.slice(-decimals);
}

function printReport(report) {
  const { terms } = report;
  const source = report.source === 'synthetic' ? 'SYNTHETIC EXAMPLE' : 'USER-SUPPLIED OBSERVATIONS';
  console.log(`${source}   ${displayUnits(terms.inputAmount, terms.inputDecimals)} ${terms.inputAsset} → ${terms.outputAsset}`);
  console.log(`Reference ${report.baseline}   Age ≤ ${report.maxAgeMs} ms   Skew ≤ ${report.maxSkewMs} ms`);
  for (const [section, title] of [['quotes', 'Quotes'], ['settlements', 'Verified settlements']]) {
    const result = report[section];
    const denominator = section === 'quotes' ? report.total : report.quotes.matched;
    console.log(`\n${title}   ${result.matched}/${denominator} matched`);
    for (const row of result.rows) {
      const net = displayUnits(row.totalNet, terms.outputDecimals);
      const comparison = row.provider === report.baseline ? 'reference' :
        `${row.deltaBps ?? 'undefined'} bps   W/T/L ${row.wins}/${row.ties}/${row.losses}`;
      console.log(`  ${row.provider}   net total ${net}   ${comparison}`);
    }
    for (const round of report.rounds) {
      for (const issue of round[section]?.issues ?? []) {
        console.log(`  Excluded ${round.id}   ${issue.provider ?? 'group'}   ${issue.reason}`);
      }
    }
  }
  console.log('\nQuotes are estimates. Settlement comparisons omit rounds without complete verified outcomes.');
}

const usage = 'Usage: node cli.mjs observations.json [--json]';
try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
  } else {
    if (!args[0] || args[0].startsWith('-') || args.length > 2 ||
        (args.length === 2 && args[1] !== '--json')) throw new Error(usage);
    const report = compareRoutes(JSON.parse(readFileSync(args[0], 'utf8')));
    if (args[1] === '--json') console.log(JSON.stringify(report, null, 2));
    else printReport(report);
    if (!report.quotes.matched) process.exitCode = 1;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
