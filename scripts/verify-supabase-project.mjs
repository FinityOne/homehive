// Guards which Supabase project an agent's MCP session can reach.
//
//   npm run verify:supabase-project
//
// The Supabase account behind this repo holds more than one project, and the
// hosted MCP server's default URL is account-scoped: `list_projects` returns
// every one of them, and `execute_sql` / `apply_migration` take whichever ref
// they are handed. Nothing about a migration aimed at the wrong project looks
// wrong — it applies cleanly, reports success, and the damage is in a database
// nobody was looking at.
//
// Pinning `?project_ref=` to homehive removes the account-level tools from the
// session altogether, so there is no other project left to name. This check is
// what keeps the pin from being quietly dropped: a bare mcp.supabase.com URL
// restores the account-wide blast radius without changing a line of app code.

import { readFileSync } from 'node:fs'

// The one source of truth. homehive, org zbujdbnttllqhmuczufc.
const HOMEHIVE_REF = 'qllfaqkfjaedrqqqtqlm'

let failures = 0
function check(name, fn) {
  try {
    fn()
    console.log(`  ✓ ${name}`)
  } catch (err) {
    failures++
    console.log(`  ✗ ${name}\n      ${err.message}`)
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}

function read(path) {
  try {
    return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  } catch {
    return null
  }
}

console.log('\nSupabase project scoping\n')

const raw = read('.mcp.json')
check('.mcp.json exists and parses', () => {
  assert(raw !== null, '.mcp.json is missing — the MCP server is unconfigured')
  JSON.parse(raw)
})

if (raw) {
  const config = JSON.parse(raw)
  const server = config.mcpServers?.supabase

  check('an mcp server named "supabase" is declared', () => {
    assert(server, 'no mcpServers.supabase entry in .mcp.json')
    assert(typeof server.url === 'string', 'mcpServers.supabase has no url')
  })

  if (server?.url) {
    const url = new URL(server.url)
    const ref = url.searchParams.get('project_ref')

    check('the MCP url pins project_ref', () => {
      assert(
        ref !== null,
        `mcpServers.supabase.url has no ?project_ref= — this session can reach ` +
          `every project in the account. Expected ?project_ref=${HOMEHIVE_REF}`,
      )
    })

    check('project_ref is homehive', () => {
      assert(
        ref === HOMEHIVE_REF,
        `project_ref is "${ref}", expected homehive "${HOMEHIVE_REF}"`,
      )
    })

    check('the pin is unambiguous', () => {
      // URLSearchParams.get returns the FIRST value, and the server reads one
      // too. A duplicate param means someone appended rather than replaced,
      // and which ref wins is then a guess.
      assert(
        url.searchParams.getAll('project_ref').length <= 1,
        'project_ref appears more than once in the MCP url',
      )
    })
  }
}

// The app's own credentials must point at the same database the agent edits,
// or a verified migration lands somewhere the running app never reads.
const env = read('.env.local')
check('.env.local points at the same project (skipped when absent)', () => {
  if (env === null) {
    console.log('      .env.local not present — skipped')
    return
  }
  const match = env.match(/^NEXT_PUBLIC_SUPABASE_URL=\s*(\S+)/m)
  assert(match, 'NEXT_PUBLIC_SUPABASE_URL is not set in .env.local')
  const ref = new URL(match[1]).hostname.split('.')[0]
  assert(
    ref === HOMEHIVE_REF,
    `.env.local targets project "${ref}" but the MCP pin is "${HOMEHIVE_REF}" — ` +
      `the app and the agent are looking at different databases`,
  )
})

console.log(
  failures === 0
    ? '\nAll Supabase project-scoping checks passed.\n'
    : `\n${failures} Supabase project-scoping check(s) FAILED.\n`,
)
process.exit(failures === 0 ? 0 : 1)
