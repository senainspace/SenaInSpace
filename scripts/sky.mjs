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
  dark: { box: ['#171d2b', '#1f2b45', '#263a62', '#2d4a80', '#345a9e'], star: ['', '#7d9bd0', '#8cc4ff', '#b5dbff', '#ffffff'], trail: '#8cc4ff', lead: '#ffffff' },
  light: { box: ['#f1f3f7', '#e1e9f6', '#cfdff5', '#b9d4f5', '#a2c8f6'], star: ['', '#7f9fd0', '#4d94dd', '#1a86e8', '#0b63bd'], trail: '#1a86e8', lead: '#0b63bd' },
}
const SIZE = [0, 4.6, 5.8, 7, 8.4]

// The travelling star visits the active days from the oldest to today, on one smooth line.
const stops = cells.filter((c) => c.level).map((c) => ({ ...c, x: left + c.col * STEP + BOX / 2, y: TOP + c.row * STEP + BOX / 2 }))
let route = '', length = 0
const reached = [0]
stops.slice(1).forEach((to, i) => {
  const from = stops[i], before = stops[i - 1] ?? from, after = stops[i + 2] ?? to
  // Short bends only, so that the line stays inside the picture.
  const bend = (v) => Math.max(-18, Math.min(18, v / 6))
  const a = { x: from.x + bend(to.x - before.x), y: from.y + bend(to.y - before.y) }
  const b = { x: to.x - bend(after.x - from.x), y: to.y - bend(after.y - from.y) }
  route += `C${f(a.x)} ${f(a.y)} ${f(b.x)} ${f(b.y)} ${f(to.x)} ${f(to.y)}`
  let last = from
  for (let k = 1; k <= 40; k++) {
    const t = k / 40, u = 1 - t
    const at = (d) => u ** 3 * from[d] + 3 * u * u * t * a[d] + 3 * u * t * t * b[d] + t ** 3 * to[d]
    const now = { x: at('x'), y: at('y') }
    length += Math.hypot(now.x - last.x, now.y - last.y)
    last = now
  }
  reached.push(length)
})
const moves = stops.length > 1
const TIME = Math.max(10, Math.min(26, length / 75))
const star = (cx, cy, r) => {
  const q = r * 0.17
  return `M${f(cx)} ${f(cy - r)}Q${f(cx + q)} ${f(cy - q)} ${f(cx + r)} ${f(cy)}Q${f(cx + q)} ${f(cy + q)} ${f(cx)} ${f(cy + r)}Q${f(cx - q)} ${f(cy + q)} ${f(cx - r)} ${f(cy)}Q${f(cx - q)} ${f(cy - q)} ${f(cx)} ${f(cy - r)}Z`
}

const css = `.s{animation:s ${TIME.toFixed(2)}s ease-out infinite;transform-box:fill-box;transform-origin:center}
@keyframes s{0%{opacity:1;transform:scale(1.45)}14%,98.5%{opacity:.6;transform:scale(.72)}100%{opacity:1;transform:scale(1.45)}}
.r{animation:r 5s linear infinite}@keyframes r{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.s{animation:none}.go{display:none}}`

mkdirSync('assets', { recursive: true })
for (const [name, t] of Object.entries(themes)) {
  let boxes = ''
  for (const { level, col, row } of cells)
    boxes += `<rect x="${f(left + col * STEP)}" y="${f(TOP + row * STEP)}" width="${BOX}" height="${BOX}" rx="3" fill="${t.box[level]}"/>`
  // Each star lights up at the moment the travelling one gets there.
  const stars = stops.map((c, i) =>
    `<path class="s" style="animation-delay:${((moves ? reached[i] / length : 0) * TIME - TIME).toFixed(2)}s" fill="${t.star[c.level]}" d="${star(c.x, c.y, SIZE[c.level])}"/>`).join('')
  let traveller = ''
  if (moves) {
    const move = (late) => `<animateMotion dur="${TIME.toFixed(2)}s" begin="${(late - TIME).toFixed(3)}s" repeatCount="indefinite" calcMode="paced"><mpath href="#w"/></animateMotion>`
    const TAIL = 16
    for (let i = TAIL; i > 0; i--)
      traveller += `<circle r="${f(2.6 * (1 - i / (TAIL + 2)))}" fill="${t.trail}" opacity="${(0.6 * (1 - i / (TAIL + 1))).toFixed(2)}">${move(i * 0.045)}</circle>`
    traveller += `<g>${move(0)}<circle r="13" fill="url(#g)"/><path class="r" fill="${t.lead}" d="${star(0, 0, 10)}"/></g>`
    traveller = `<defs><path id="w" d="M${f(stops[0].x)} ${f(stops[0].y)}${route}"/><radialGradient id="g"><stop stop-color="${t.trail}" stop-opacity=".55"/><stop offset="1" stop-color="${t.trail}" stop-opacity="0"/></radialGradient></defs>`
      + `<g class="go">${traveller}<animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.02;.97;1" dur="${TIME.toFixed(2)}s" begin="${(-TIME).toFixed(2)}s" repeatCount="indefinite"/></g>`
  }
  writeFileSync(`assets/sky-${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img"><title>Contributions in the last year</title><style>${css}</style>${boxes}${stars}${traveller}</svg>\n`)
}
console.log(`${days.length} days, ${stops.length} stars, one tour takes ${TIME.toFixed(1)} s`)
