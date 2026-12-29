// A single fixture for exercising the product's native test integration.
import test from 'node:test'
import assert from 'node:assert/strict'

test('application', async t => {
  await t.test('opens the project', t => {
    const mode = process.env.SAMPLE_STATE
    if (mode === 'skip') return t.skip('not available')
    if (mode === 'crash') throw new Error('private-path-that-must-not-appear')
    const actual = mode === 'broken' ? 'no-entry' : mode === 'other' ? 'syntax-error' : 'ready'
    assert.equal(actual, 'ready', 'private-assertion-that-must-not-appear')
  })
  await t.test('retains the project name', () => assert.equal('demo', 'demo'))
})
