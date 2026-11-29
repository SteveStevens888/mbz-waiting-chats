import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Waiting } from '../types'

const waiting = atom({ plugin: 'mbz-waiting-chats', key: 'waiting' } as const, [] as Waiting[])
const now = atom({ plugin: 'mbz-waiting-chats', key: 'now' } as const, 0)

const COLORS = ['#C9B6F2', '#A8E6C1', '#F7B8D2', '#FFD8A8', '#A9D6F5', '#F5B7A6', '#A8E8E0', '#E3F2A6']
const MAX_AGE = 12 * 60 * 60 * 1000

type Entry = { name: string; color: string; since: number; link?: string; seen?: boolean }

const EMOJI: Record<string, string> = {
  '🟣': '#C9B6F2', '🟢': '#A8E6C1', '🔴': '#F5B7A6', '🟠': '#FFD8A8',
  '🟡': '#FFF1A8', '🔵': '#A9D6F5', '🟤': '#D7C4B7', '⚪': '#EEEEEE',
}

async function appSession(
  $: EngineInterface,
  cliId: string,
): Promise<{ localId: string; title: string; scheduled: boolean } | null> {
  try {
    await ensureHome($)
    const r = await $.process.run(['grep', '-rl', cliId, sessionsDir()])
    const files = r.stdout.split('\n').filter(l => /\/local_[^/]+\.json$/.test(l))
    for (const file of files) {
      const d = JSON.parse(await $.fs.read(file)) as {
        sessionId?: string
        cliSessionId?: string
        title?: string
        scheduledTaskId?: string
      }
      if (d.sessionId && d.cliSessionId === cliId) {
        return { localId: d.sessionId, title: d.title ?? '', scheduled: Boolean(d.scheduledTaskId) }
      }
    }
    return null
  } catch {
    return null
  }
}

function colorFor(id: string): string {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return COLORS[h % COLORS.length] ?? '#C9B6F2'
}

let HOME = ''
const boardDir = (): string => `${HOME}/.claude/mbz-board`
const sessionsDir = (): string => `${HOME}/Library/Application Support/Claude/claude-code-sessions`

async function ensureHome($: EngineInterface): Promise<void> {
  if (HOME) return
  const r = await $.process.run(['/bin/sh', '-c', 'printf %s "$HOME"'])
  HOME = r.stdout.trim()
}

// Nur melden, wenn die Antwort am Ende eine Frage stellt oder eine Aufgabe fertig meldet
// (letzte ~400 Zeichen, ohne Links/Code). Reine Zwischenstände zählen nicht.
const DONE = /(ziel erreicht|fertig|erledigt|abgeschlossen|gebaut|ist online|veröffentlicht|\bdone\b|finished|completed|built|deployed|published|✅)/i
function asksSomething(answer: string): boolean {
  const tail = answer
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .trim()
    .slice(-400)
  return /\?/.test(tail) || DONE.test(tail)
}

function fileOf(id: string): string {
  return `${boardDir()}/${id.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`
}

// lastFocusedAt der kürzlich geänderten Desktop-Sessions: wann Mel zuletzt in welchem Chat war.
// Dazu: welche Chats Läufe geplanter Aufgaben sind (scheduledTaskId) – die werden nie gemeldet.
async function focusTimes(
  $: EngineInterface,
): Promise<{ times: Map<string, number>; current: string; scheduled: Set<string> }> {
  const times = new Map<string, number>()
  const scheduled = new Set<string>()
  let current = ''
  let best = 0
  try {
    const r = await $.process.run([
      'find', sessionsDir(), '-name', 'local_*.json', '-mmin', '-720',
      '-exec', 'grep', '-Ho', '-e', '"lastFocusedAt": *[0-9]*', '-e', '"scheduledTaskId": *"[^"]', '{}', '+',
    ])
    for (const line of r.stdout.split('\n')) {
      const s = /(local_[^/]+)\.json:"scheduledTaskId"/.exec(line)
      if (s?.[1]) {
        scheduled.add(s[1])
        continue
      }
      const m = /(local_[^/]+)\.json:"lastFocusedAt": *(\d+)/.exec(line)
      if (!m || !m[1] || !m[2]) continue
      const at = Number(m[2])
      times.set(m[1], at)
      if (at > best) { best = at; current = m[1] }
    }
  } catch {
    // ohne Desktop-App: keine Fokus-Infos
  }
  return { times, current, scheduled }
}

async function readBoard($: EngineInterface, myId: string, t: number): Promise<Waiting[]> {
  await ensureHome($)
  const DIR = boardDir()
  if (!(await $.fs.exists(DIR))) return []
  const focus = await focusTimes($)
  const out: Waiting[] = []
  for (const f of await $.fs.list(DIR)) {
    if (f.kind !== 'file' || !f.name.endsWith('.json') || f.size === 0) continue
    const id = f.name.slice(0, -5)
    if (id === myId.replace(/[^a-zA-Z0-9_-]/g, '_')) continue
    try {
      const w = JSON.parse(await $.fs.read(`${DIR}/${f.name}`)) as Entry
      if (w.seen || t - w.since >= MAX_AGE) continue
      const localId = w.link?.split('/').pop() ?? ''
      const seenAt = focus.times.get(localId) ?? 0
      if (localId && (seenAt > w.since || focus.current === localId || focus.scheduled.has(localId))) {
        // Mel war seitdem in diesem Chat (oder ist gerade drin) oder es ist eine geplante Aufgabe: nicht mehr melden
        await $.fs.write(`${DIR}/${f.name}`, JSON.stringify({ ...w, seen: true }))
        continue
      }
      out.push({ id, ...w })
    } catch {
      // leere oder halbe Datei: überspringen
    }
  }
  return out.sort((a, z) => a.since - z.since)
}

async function clearEntry($: EngineInterface, id: string): Promise<void> {
  await ensureHome($)
  const path = `${boardDir()}/${id.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`
  if (await $.fs.exists(path)) await $.fs.write(path, '')
}

export const register: Register = on => {
  let myId = ''

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    myId = await $.session.id()
    $.clock.every(2000, async () => {
      const t = await $.clock.now()
      const list = await readBoard($, myId, t)
      await update($, waiting, () => list)
      await update($, now, () => t)
    })
    return result
  })

  on('prompt.submit', async ($, e, next) => {
    if (!myId) myId = await $.session.id()
    await clearEntry($, myId)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId) return result
    if (!myId) myId = await $.session.id()
    const app = await appSession($, myId)
    if (e.isAborted || app?.scheduled || !asksSomething(e.answer)) {
      await clearEntry($, myId)
      return result
    }
    const cwd = await $.session.cwd()
    const folder = cwd.split('/').filter(Boolean).pop()?.trim() ?? 'Chat'
    const title = app?.title || folder
    const mark = Object.keys(EMOJI).find(k => title.startsWith(k))
    const name = mark ? title.slice(mark.length).trim() : title
    const color = (mark && EMOJI[mark]) || colorFor(app?.localId ?? myId)
    const entry: Entry = { name, color, since: await $.clock.now() }
    if (app) entry.link = `claude://claude.ai/epitaxy/${app.localId}`
    await ensureHome($)
    await $.fs.write(fileOf(myId), JSON.stringify(entry))
    return result
  })

  on('session.end', async ($, e, next) => {
    if (myId) await clearEntry($, myId)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const list = await read($, waiting)
    if (e.props.hasSurvey || list.length === 0) return next(e)
    const t = await read($, now)
    const { Box, Button, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column" alignItems="flex-start">
        {list.map(w => {
          const mins = Math.max(0, Math.round((t - w.since) / 60000))
          return (
            <Box key={w.id} flexDirection="row" gap={1} alignSelf="flex-start" flexGrow={0}>
              <Text size="body" color={w.color} bold>◀</Text>
              {w.link ? (
                <Button
                  key={`go-${w.id}`}
                  plain
                  onPress={async () => {
                    if (w.link) await $.process.run(['open', w.link])
                  }}
                >
                  {w.name}
                </Button>
              ) : (
                <Text size="body" color={w.color} bold>{w.name}</Text>
              )}
              <Text size="body" color={w.color}>{`wartet auf dich · seit ${mins} Min`}</Text>
              <Button
                key={`x-${w.id}`}
                plain
                onPress={async () => {
                  await clearEntry($, w.id)
                  await update($, waiting, l => l.filter(x => x.id !== w.id))
                }}
              >
                <Text size="body" color={w.color}>×</Text>
              </Button>
            </Box>
          )
        })}
      </Box>
    )
  })
}
