import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Package } from 'lingcat-protocol'
import ConnectionRegistry from '../packages/server-core/core/realtime/ConnectionRegistry.ts'
import MethodRegistry from '../packages/server-core/core/realtime/MethodRegistry.ts'

test('connection registry tracks sessions and removes empty users', () => {
    const registry = new ConnectionRegistry()
    const sent: string[] = []

    registry.register('u1', 's1', () => sent.push('s1'))
    registry.register('u1', 's2', () => sent.push('s2'))
    assert.equal(registry.isOnline('u1'), true)
    assert.equal(registry.connectionCount('u1'), 2)

    registry.sendToUser('u1', (send) => send({} as Package))
    assert.deepEqual(sent.sort(), ['s1', 's2'])

    registry.unregister('u1', 's1')
    assert.equal(registry.connectionCount('u1'), 1)
    registry.unregister('u1', 's2')
    assert.equal(registry.isOnline('u1'), false)
    assert.equal(registry.connectionCount('u1'), 0)
})

test('method registry stops after the first handled method', async () => {
    const calls: number[] = []
    const methods = new MethodRegistry()
        .register(() => { calls.push(1); return false })
        .register(() => { calls.push(2); return true })
        .register(() => { calls.push(3); return true })

    assert.equal(await methods.dispatch({} as any), true)
    assert.deepEqual(calls, [1, 2])
})
