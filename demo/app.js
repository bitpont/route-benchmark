// Embedded alongside the library and fixture by build.mjs. Use integers
// for every amount and ratio. Only the width of the chart uses a Number.
const $ = id => document.getElementById(id)
const show = (id, value) => { $(id).textContent = value }
const cent = 10000n
const scale = 100n * cent
const sample = (round, provider) => round.samples.find(row => row.provider === provider)
const firstA = sample(fixture.rounds[0], 'route-a').settlement
const firstB = sample(fixture.rounds[0], 'route-b').settlement
const breakEven = BigInt(firstB.amountOut) - (BigInt(firstA.amountOut) - BigInt(firstA.externalCost))
let all = false

function format(value, signed = false, decimals = 6) {
  const raw = BigInt(value)
  const amount = raw < 0n ? -raw : raw
  const prefix = raw < 0n ? '−' : signed && raw > 0n ? '+' : ''
  return prefix + amount / scale + '.' + String(amount % scale).padStart(6, '0').slice(0, decimals)
}
const sign = n => n === 0n ? 'zero' : n < 0n ? 'minus' : 'plus'

function plot(id, result) {
  const [a, b] = result.rows
  const delta = BigInt(b.delta)
  const count = result.matched
  const name = id === 'quote' ? 'Quoted' : 'Settled'
  $(id === 'quote' ? 'quoted' : 'settled').dataset.sign = sign(delta)
  show(id + 'Count', name + ' · ' + count + (count === 1 ? ' round' : ' rounds'))
  show(id + 'A', format(a.totalNet))
  show(id + 'B', format(b.totalNet))
  show(id + 'Delta', format(delta, true))
  const bar = $(id + 'Bar').style
  bar.left = 50 + Math.min(0, Number(delta) / Number(cent)) + '%'
  bar.width = Math.abs(Number(delta) / Number(cent)) + '%'
}

function line(parent, tag, value) {
  const element = document.createElement(tag)
  element.textContent = value
  parent.append(element)
}

function evidence(data, report) {
  const rounds = $('rounds')
  const math = $('math')
  rounds.replaceChildren()
  math.replaceChildren()
  show('counts', report.quotes.matched + ' quote pairs · ' + report.settlements.matched + ' settlement pair')
  report.rounds.forEach(({quotes,settlements}, index) => {
    const row = document.createElement('div')
    const pair = data.rounds[index]
    const b = sample(pair, 'route-b')
    row.dataset.state = !quotes.matched ? 'excluded' : settlements.matched ? 'matched' : 'partial'
    const issue = quotes.issues?.[0] ?? settlements?.issues?.[0]
    const label = issue ? {
      late: 'B arrived ' + (b.receivedMs - pair.decisionMs) + ' ms late',
      'terms-mismatch': 'B used the wrong network',
      failed: 'B failed to settle'
    }[issue.reason] : 'Both stages matched'
    line(row, 'dt', 'Round ' + (index + 1))
    line(row, 'dd', label || 'Excluded')
    rounds.append(row)
    for (const [phase, result] of [['Quote', quotes], ['Settlement', settlements]]) {
      const prefix = 'Round ' + (index + 1) + ' · ' + phase + ' · '
      if (!result?.matched) {
        const reasons = result?.issues.map(i => i.provider + ' / ' + i.reason).join(', ')
        line(math,'li', prefix + (reasons || 'Skipped after quote exclusion'))
        continue
      }
      const parts = data.providers.map((provider, i) => {
        const q = sample(pair, provider)
        const x = phase === 'Quote' ? q : q.settlement
        return (i === 0 ? 'A ' : 'B ') + format(x.amountOut) + ' − ' +
          format(x.externalCost) + ' = ' + format(result.net[i])
      })
      line(math, 'li', prefix + parts.join(' · '))
    }
  })
  show('report', JSON.stringify(report,null,2))
}

function draw() {
  const data = JSON.parse(JSON.stringify(fixture))
  const cost = BigInt($('cost').value) * cent
  sample(data.rounds[0], 'route-b').settlement.externalCost = String(cost)
  const report = compareRoutes(data)
  const selected = all ? report : compareRoutes({...data, rounds: data.rounds.slice(0,1)})
  $('first').setAttribute('aria-pressed', String(!all))
  $('all').setAttribute('aria-pressed', String(all))
  show('price', format(cost,false,2))
  $('cost').setAttribute('aria-valuetext', format(cost,false,2) + ' output tokens')
  plot('quote', selected.quotes)
  plot('settled', selected.settlements)
  const row = selected.settlements.rows[1]
  const delta = BigInt(row.delta)
  $('result').dataset.sign = sign(delta)
  show('verdict', delta < 0n ? 'Route A delivered more' :
    delta > 0n ? 'Route B delivered more' : 'Both routes delivered the same amount')
  show('delta', (delta > 0n ? '+' : '') + row.deltaBps.replace('-', '−') + ' bps')
  show('reason', delta === 0n ? 'After costs, the two routes tie on the first trade.' :
    'Route B delivered ' + format(delta < 0n ? -delta : delta) +
    (delta < 0n ? ' less' : ' more') + ' than A on the first trade.')
  show('explain', 'The routes tie when B’s external cost is ' +
    format(breakEven, false, 2) + ' output tokens. Below that cost B wins. Above it A wins.')
  show('context', all ? 'The totals cover different sets of rounds. Use the first round to compare the same trades.' :
    'Both quotes and both receipts cover the same input. Amounts are in output tokens after costs.')
  evidence(data,report)
}

$('first').onclick = () => { all = false; draw() }
$('all').onclick = () => { all = true; draw() }
$('cost').oninput = draw
$('tie').onclick = () => { $('cost').value = String(breakEven / cent); draw() }
$('reset').onclick = () => { $('cost').value = String(BigInt(firstB.externalCost) / cent); draw() }
$('reset').click()
