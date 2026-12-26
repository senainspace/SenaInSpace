// Draws the contribution graph as a night sky: every active day is a star. Run: node scripts/sky.mjs <user>
import { mkdirSync, writeFileSync } from 'node:fs'

const user = process.argv[2]
const token = process.env.GITHUB_TOKEN
if (!user) throw new Error('Usage: node scripts/sky.mjs <user>')

const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE']

async function fromApi() {
  const query = 'query($user:String!){user(login:$user){contributionsCollection{contributionCalendar{weeks{contributionDays{date contributionLevel}}}}}}'
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST', headers: { authorization: `bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables: { user } }),
  })
  const json = await res.json()
  if (!res.ok || json.errors) throw new Error(`GitHub API: ${res.status} ${JSON.stringify(json.errors ?? '')}`)
  return json.data.user.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays)
    .map((d) => ({ date: d.date, level: LEVELS.indexOf(d.contributionLevel) }))
}

// Without a token (on your own computer) the public page is read.
async function fromPage() {
  const html = await (await fetch(`https://github.com/users/${user}/contributions`)).text()
  return [...html.matchAll(/<td[^>]*data-date[^>]*>/g)].map(([td]) => ({
    date: td.match(/data-date="([^"]+)"/)[1], level: Number(td.match(/data-level="(\d)"/)[1]),
  }))
}

const days = (token ? await fromApi() : await fromPage()).sort((a, b) => a.date.localeCompare(b.date))
if (days.length < 300) throw new Error(`Only ${days.length} days found, the pictures were left as they are.`)

const W = 840, STEP = 15.8, BOX = 12, TOP = 8, H = 126
const first = new Date(days[0].date + 'T00:00Z')
const cells = days.map((d) => {
  const n = Math.round((new Date(d.date + 'T00:00Z') - first) / 864e5) + first.getUTCDay()
  return { level: d.level, col: Math.floor(n / 7), row: n % 7 }
})
const cols = Math.max(...cells.map((c) => c.col)) + 1
const left = (W - cols * STEP + STEP - BOX) / 2
const f = (n) => String(+n.toFixed(1))

const themes = {
  dark: { box: ['#171d2b', '#1f2b45', '#263a62', '#2d4a80', '#345a9e'], star: ['', '#7d9bd0', '#8cc4ff', '#b5dbff', '#ffffff'], trail: '#b5dbff' },
  light: { box: ['#f1f3f7', '#e1e9f6', '#cfdff5', '#b9d4f5', '#a2c8f6'], star: ['', '#7f9fd0', '#4d94dd', '#1a86e8', '#0b63bd'], trail: '#1a86e8' },
}
const SIZE = [0, 4.6, 5.8, 7, 8.4]

const css = `.s{animation:s 7s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
@keyframes s{0%,36%,100%{opacity:.5;transform:scale(.68)}12%{opacity:1;transform:scale(1.2)}}
.m{opacity:0;animation:m 11s ease-in infinite}
@keyframes m{0%,62%{opacity:0;transform:translate(0,0)}65%{opacity:.9}74%,100%{opacity:0;transform:translate(330px,96px)}}
@media(prefers-reduced-motion:reduce){.s,.m{animation:none}}`

mkdirSync('assets', { recursive: true })
for (const [name, t] of Object.entries(themes)) {
  let boxes = '', stars = ''
  for (const { level, col, row } of cells) {
    const x = left + col * STEP, y = TOP + row * STEP
    boxes += `<rect x="${f(x)}" y="${f(y)}" width="${BOX}" height="${BOX}" rx="3" fill="${t.box[level]}"/>`
    if (!level) continue
    const cx = x + BOX / 2, cy = y + BOX / 2, r = SIZE[level], q = r * 0.17
    // The light runs from the oldest day to today.
    const delay = (col / cols) * 7 + row * 0.09 - 7
    stars += `<path class="s" style="animation-delay:${delay.toFixed(2)}s" fill="${t.star[level]}" d="M${f(cx)} ${f(cy - r)}Q${f(cx + q)} ${f(cy - q)} ${f(cx + r)} ${f(cy)}Q${f(cx + q)} ${f(cy + q)} ${f(cx)} ${f(cy + r)}Q${f(cx - q)} ${f(cy + q)} ${f(cx - r)} ${f(cy)}Q${f(cx - q)} ${f(cy - q)} ${f(cx)} ${f(cy - r)}Z"/>`
  }
  const meteor = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop stop-color="${t.trail}" stop-opacity="0"/><stop offset="1" stop-color="${t.trail}"/></linearGradient></defs><g class="m"><path transform="translate(360 6) rotate(16.2)" fill="url(#g)" d="M0 0L70 -1.1A1.1 1.1 0 0 1 70 1.1Z"/></g>`
  writeFileSync(`assets/sky-${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img"><title>Contributions in the last year</title><style>${css}</style>${boxes}${stars}${meteor}</svg>\n`)
}
console.log(`${days.length} days, ${cells.filter((c) => c.level).length} stars, ${cols} columns`)
