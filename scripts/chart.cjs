// Reproduce the README figure from the browser model. Run with Node.js.
const { simulate, analyze } = require('../web/ledger.js')
const fs = require('node:fs')
const path = require('node:path')
const bars = [0, 5, 10, 15, 20].map((share, i) => {
  const { inflation } = analyze(simulate(share))
  const width = Math.round(100 * inflation * 24)
  return `<g transform="translate(42 ${108 + i * 39})">
    <text y="16">${share}%</text>
    <rect x="80" width="600" height="18" rx="3" fill="#2b3035"/>
    <rect x="80" width="${width}" height="18" rx="3" fill="${share === 5 ? '#9adacc' : '#bec6ce'}"/>
    <text x="${width+94}" y="16">${(100 * inflation).toFixed(1)}%</text>
  </g>`
})
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 334" font-family="system-ui,sans-serif" font-size="17" fill="#f4f5f6" role="img">
  <title>Seven-day price changes by simulated bot share</title>
  <rect width="800" height="334" rx="16" fill="#111418"/>
  <text x="42" y="46" font-size="25" font-weight="600">What happens to prices as bot share rises?</text>
  <text x="42" y="85" font-size="13" fill="#b4bbc1" letter-spacing="1">BOTS</text>
  <text x="122" y="85" font-size="13" fill="#b4bbc1" letter-spacing="1">SEVEN-DAY INFLATION</text>
  ${bars.join('\n  ')}
  <text x="42" y="313" font-size="15" fill="#b4bbc1">Synthetic market  /  500 accounts  /  21 days  /  default rewards and scarcity</text>
</svg>
`
fs.writeFileSync(path.join(__dirname, 'simulation.svg'), svg)
