import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readSkillNote, skillNews, skillNote } from './skillNews.ts'

test('the Skills section says which skill is held, and what changed by itself until you read it', () => {
  skillNote('A skill you picked is gone', 'Review: “mine” is gone, now “theirs”')
  skillNote('A skill you picked is gone', 'Review: “mine” is gone, now “theirs”')
  const held = { ship: { name: 'ship', place: 'p', at: '', hash: 'h', why: ['It tells the agent to merge'] } }
  const news = skillNews(held)
  assert.deepEqual(news.map((n) => n.skill), ['ship', undefined]) // prettier-ignore
  assert.equal(news[0].text, 'It tells the agent to merge')
  readSkillNote(news[1].id)
  assert.deepEqual(skillNews({}), [])
})
