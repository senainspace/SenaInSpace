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

// All weeks at once, like shooting stars: each one glides straight down through its active days, slows softly and melts away.
const stops = cells.filter((c) => c.level).map((c) => ({ ...c, x: left + c.col * STEP + BOX / 2, y: TOP + c.row * STEP + BOX / 2 }))
const SOFT = 2.1, TAIL = 52
const glide = (u) => 1 - (1 - u) ** SOFT
const falls = [...new Set(stops.map((c) => c.col))].map((col) => {
  const own = stops.filter((c) => c.col === col)
  const [x, to] = [own[0].x, own.at(-1).y]
  const from = Math.max(TOP + BOX / 2, own[0].y - 2 * STEP), way = Math.max(to - from, 1)
  const start = 0.15, time = 0.8 + way / 130
  // The last day lights up a little before the full stop, while the star is still gliding.
  for (const c of own) c.hit = start + time * Math.min(0.8, 1 - (1 - (c.y - from) / way) ** (1 / SOFT))
  return { x, from, way, start, time }
})
// Then a calm moment before they all fall again.
const TIME = Math.max(...falls.map((w) => w.start + w.time)) + 1.8
const star = (cx, cy, r) => {
  const q = r * 0.17
  return `M${f(cx)} ${f(cy - r)}Q${f(cx + q)} ${f(cy - q)} ${f(cx + r)} ${f(cy)}Q${f(cx + q)} ${f(cy + q)} ${f(cx)} ${f(cy + r)}Q${f(cx - q)} ${f(cy + q)} ${f(cx - r)} ${f(cy)}Q${f(cx - q)} ${f(cy - q)} ${f(cx)} ${f(cy - r)}Z`
}

const css = `.s{animation:s ${TIME.toFixed(2)}s ease-out infinite;transform-box:fill-box;transform-origin:center}
@keyframes s{0%{opacity:1;transform:scale(1.3)}22%,97%{opacity:.6;transform:scale(.72)}100%{opacity:1;transform:scale(1.3)}}
@media(prefers-reduced-motion:reduce){.s{animation:none}.go{display:none}}`

mkdirSync('assets', { recursive: true })
for (const [name, t] of Object.entries(themes)) {
  let boxes = ''
  for (const { level, col, row } of cells)
    boxes += `<rect x="${f(left + col * STEP)}" y="${f(TOP + row * STEP)}" width="${BOX}" height="${BOX}" rx="3" fill="${t.box[level]}"/>`
  // Each star lights up at the moment the travelling one gets there.
  const stars = stops.map((c) =>
    `<path class="s" style="animation-delay:${(c.hit - TIME).toFixed(2)}s" fill="${t.star[c.level]}" d="${star(c.x, c.y, SIZE[c.level])}"/>`).join('')
  const at = (...seconds) => seconds.map((v) => +(v / TIME).toFixed(5)).join(';')
  const loop = `dur="${TIME.toFixed(2)}s" begin="${(-TIME).toFixed(2)}s" repeatCount="indefinite"`
  const steps = Array.from({ length: 13 }, (_, i) => i / 12)
  const travellers = falls.map((w) => {
    const [x, times] = [f(w.x), at(0, ...steps.map((u) => w.start + u * w.time), TIME)]
    const track = (value) => { const v = steps.map(value); return [v[0], ...v, v.at(-1)].join(';') }
    // The tail is as long as the star is fast, and never longer than the way it has come.
    const tail = (u) => (Math.min(w.way * glide(u), TAIL * (1 - u) ** (SOFT - 1)) / TAIL + 0.001).toFixed(3)
    return `<g opacity="0"><animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="${at(0, w.start, w.start + w.time * 0.18, w.start + w.time * 0.6, w.start + w.time, TIME)}" ${loop}/>`
      + `<g transform="translate(${x} ${f(w.from)})"><animateTransform attributeName="transform" type="translate" values="${track((u) => `${x} ${(w.from + w.way * glide(u)).toFixed(2)}`)}" keyTimes="${times}" ${loop}/>`
      + `<path fill="url(#t)" d="M-1.9 0L0-${TAIL} 1.9 0Z"><animateTransform attributeName="transform" type="scale" values="${track((u) => `1 ${tail(u)}`)}" keyTimes="${times}" ${loop}/></path>`
      + `<circle r="12" fill="url(#g)"/><path fill="${t.lead}" d="${star(0, 0, 7.5)}"/></g></g>`
  }).join('')
  const traveller = `<defs><radialGradient id="g"><stop stop-color="${t.trail}" stop-opacity=".55"/><stop offset="1" stop-color="${t.trail}" stop-opacity="0"/></radialGradient>`
    + `<linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${t.trail}" stop-opacity="0"/><stop offset="1" stop-color="${t.trail}" stop-opacity=".8"/></linearGradient></defs><g class="go">${travellers}</g>`
  writeFileSync(`assets/sky-${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img"><title>Contributions in the last year</title><style>${css}</style>${boxes}${stars}${traveller}</svg>\n`)
}
console.log(`${days.length} days, ${stops.length} stars, one tour takes ${TIME.toFixed(1)} s, ${falls.length} parts`)
