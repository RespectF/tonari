import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MOST_SHOWN, modelsToShow } from '../src/core/models.js'

const names = ['deepseek-flash', 'deepseek-pro']

test('框里已经填着一个模型时，读到几个就列几个', () => {
  assert.deepEqual(modelsToShow(names, 'deepseek-flash'), names)
  assert.deepEqual(modelsToShow(names, ' DeepSeek-Flash '), names)
  assert.deepEqual(modelsToShow(names, ''), names)
})

test('打字才筛；筛不到就全列', () => {
  assert.deepEqual(modelsToShow(names, 'pro'), ['deepseek-pro'])
  assert.deepEqual(modelsToShow(names, 'gpt'), names)
})

test('上百个只先列一部分，打字能找到后面的', () => {
  const many = Array.from({ length: 300 }, (_item, index) => `model-${index}`)
  assert.equal(modelsToShow(many, '').length, MOST_SHOWN)
  assert.deepEqual(modelsToShow(many, 'model-299'), modelsToShow(many, ''))
  assert.deepEqual(modelsToShow(many, '-299'), ['model-299'])
})
