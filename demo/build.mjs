import { readFileSync, writeFileSync } from 'node:fs'
import { compareRoutes } from '../index.mjs'

const load = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const fixture = JSON.parse(load('examples/synthetic.json'))
const report = compareRoutes(fixture)
if (report.source !== 'synthetic' || report.providers.join() !== 'route-a,route-b' ||
    report.total !== 4 || report.terms.outputDecimals !== 6 ||
    report.quotes.matched !== 2 || report.settlements.matched !== 1 ||
    !report.rounds[0].settlements?.matched) throw Error('Review the demo before changing the example')
const library = load('index.mjs').replace(/^export (?=(?:function|const|class) )/gm, '')
const source = [';(() => {', library,
  'const fixture = ' + JSON.stringify(fixture).replaceAll('<', '\\u003c') + ';',
  load('demo/app.js'), '})();'].join('\n')
if (/<\/script/i.test(source) || /^export |^import /m.test(source)) throw Error('Expected self-contained script')
const output = load('demo/layout.html')
  .replace('/*LICENSE*/', () => load('LICENSE').trimEnd())
  .replace('/*OFFLINE_CODE*/', () => source)
const name = 'Bitpont-Route-Benchmark.html'
if (process.argv.includes('--check')) {
  if (load(name) !== output) throw Error('Rebuild with node demo/build.mjs')
} else writeFileSync(new URL('../' + name, import.meta.url), output)
