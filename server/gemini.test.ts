import assert from 'node:assert/strict'
import test from 'node:test'
import { geminiArgs, geminiTranslator } from './providers.ts'
test('Gemini: Claude Code flags in, its stream-json read back as Claude Code stream lines; a lapsed sign-in is an error', () => {
  const a = geminiArgs('g', [
    '-p',
    'hello',
    '--model',
    'haiku',
    '--json-schema',
    '{"type":"object"}',
    '--resume',
    'abc',
    '--output-format',
    'json',
  ])
  assert.ok(a.args.includes('--resume'))
  assert.ok(a.prompt.includes('JSON schema'))
  assert.equal(a.json, true)
  const t = geminiTranslator('g', undefined, false)
  const out = [
    { type: 'init', session_id: 's1', model: 'gemini-3-pro' },
    { type: 'message', role: 'assistant', content: 'Look', delta: true },
    { type: 'tool_use', tool_name: 'run_shell_command', tool_id: 't1', parameters: { command: 'ls' } },
    { type: 'tool_result', tool_id: 't1', status: 'success', output: 'a b' },
    { type: 'message', role: 'assistant', content: 'Done {"ok":true}', delta: true },
    { type: 'result', status: 'success', stats: { input_tokens: 100, cached: 40, output_tokens: 7 } },
  ]
    .flatMap((e) => t.line(JSON.stringify(e)))
    .concat(t.end())
    .map((l) => JSON.parse(l))
  assert.equal(out[0].session_id, 's1')
  assert.equal(out[1].message.content[0].text, 'Look')
  assert.equal(out[2].message.content[0].name, 'Bash')
  const r = out.at(-1)
  assert.equal(r.type, 'result')
  assert.equal(r.result, 'Done {"ok":true}')
  assert.deepEqual(r.structured_output, { ok: true })
  assert.equal(r.usage.cache_read_input_tokens, 40)
  assert.equal(r.total_cost_usd, 0)
  const bad = geminiTranslator('g', undefined, false)
  bad.line('Opening authentication page in your browser.')
  const br = JSON.parse(bad.end().at(-1)!)
  assert.equal(br.is_error, true)
})
