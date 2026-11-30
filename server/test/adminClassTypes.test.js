import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import { CLASS_TYPE_COLORS } from '../src/services/adminClassTypes.js';
import { createAdmin, createClassType, createGroup, createInstructor, createStudio, defaultBranchId, pool, resetDb } from './helpers.js';
import { clientFor, useServer } from './http.js';

// Ders türleri: yönetici tür ekler, düzenler, kapatır, açar. Tür yalnızca etikettir (tasarım: 2026-11-30-class-types).
useServer();
after(() => pool.end());
beforeEach(resetDb);

async function setup() {
  const studio = await createStudio();
  const c = await clientFor(await createAdmin(studio));
  return { studio, c };
}

const list = async (c) => (await c.request('GET', '/api/admin/class-types')).body.classTypes;
const create = (c, body) => c.request('POST', '/api/admin/class-types', body);

describe('class types', () => {
  test('creates, lists, updates a class type', async () => {
    const { c } = await setup();
    const created = await create(c, { name: '  Mat   Pilates ', color: 'sage' });
    assert.equal(created.status, 201);
    const id = created.body.classTypeId;
    assert.ok(id);

    assert.deepEqual(await list(c), [{ id, name: 'Mat Pilates', color: 'sage', isActive: true, groupCount: 0 }]);

    const updated = await c.request('PUT', `/api/admin/class-types/${id}`, { name: 'Mat Pilates', color: 'rose' });
    assert.equal(updated.status, 200);
    assert.deepEqual(updated.body.classType, { id, name: 'Mat Pilates', color: 'rose', isActive: true, groupCount: 0 });
  });

  test('validation codes', async () => {
    const { c } = await setup();
    for (const [body, code] of [
      [{ name: 'A', color: 'sage' }, 'INVALID_CLASS_TYPE_NAME'],
      [{ name: 'x'.repeat(41), color: 'sage' }, 'INVALID_CLASS_TYPE_NAME'],
      [{ color: 'sage' }, 'INVALID_CLASS_TYPE_NAME'],
      [{ name: 'Mat', color: 'red' }, 'INVALID_CLASS_TYPE_COLOR'],
      [{ name: 'Mat' }, 'INVALID_CLASS_TYPE_COLOR'],
    ]) {
      const res = await create(c, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.body.error.code, code, JSON.stringify(body));
    }
    assert.deepEqual(await list(c), []);
  });

  test('duplicate names are refused across case, Turkish I and spacing', async () => {
    const { studio, c } = await setup();
    await create(c, { name: 'Mat Pilates', color: 'sage' });
    await create(c, { name: 'Işık', color: 'sky' });
    await createClassType(studio, { name: 'Step', isActive: false });
    for (const name of ['mat  pilates', 'ışık', 'step']) {
      const res = await create(c, { name, color: 'rose' });
      assert.equal(res.status, 409, name);
      assert.equal(res.body.error.code, 'CLASS_TYPE_NAME_TAKEN', name);
    }
  });

  test('renaming a type to a different case of its own name succeeds', async () => {
    const { c } = await setup();
    const { body } = await create(c, { name: 'mat', color: 'sage' });
    const res = await c.request('PUT', `/api/admin/class-types/${body.classTypeId}`, { name: 'Mat', color: 'sage' });
    assert.equal(res.status, 200);
    assert.equal(res.body.classType.name, 'Mat');
  });

  test('close and reopen, even with open groups', async () => {
    const { studio, c } = await setup();
    const id = await createClassType(studio);
    const group = await createGroup(studio);
    await pool.query('UPDATE groups SET class_type_id = $2 WHERE id = $1', [group, id]);

    const closed = await c.request('POST', `/api/admin/class-types/${id}/close`, {});
    assert.equal(closed.status, 200);
    assert.equal(closed.body.classTypes[0].isActive, false);

    const reopened = await c.request('POST', `/api/admin/class-types/${id}/reopen`, {});
    assert.equal(reopened.status, 200);
    assert.equal(reopened.body.classTypes[0].isActive, true);
  });

  test('groupCount counts open groups only', async () => {
    const { studio, c } = await setup();
    const id = await createClassType(studio);
    const open = await createGroup(studio);
    const closed = await createGroup(studio);
    await pool.query('UPDATE groups SET class_type_id = $2 WHERE id = ANY($1)', [[open, closed], id]);
    await pool.query('UPDATE groups SET is_active = false WHERE id = $1', [closed]);
    assert.equal((await list(c))[0].groupCount, 1);
  });

  test('groupCount ignores extra sessions', async () => {
    const { studio, c } = await setup();
    const id = await createClassType(studio);
    const regular = await createGroup(studio);
    const extra = await createGroup(studio);
    await pool.query('UPDATE groups SET class_type_id = $2 WHERE id = ANY($1)', [[regular, extra], id]);
    await pool.query("UPDATE groups SET kind = 'extra' WHERE id = $1", [extra]);
    assert.equal((await list(c))[0].groupCount, 1);
  });

  test('an emoji-only name is a validation error, not a server error', async () => {
    const { c } = await setup();
    const res = await create(c, { name: '🧘', color: 'sage' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'INVALID_CLASS_TYPE_NAME');
  });

  test('unknown id gives CLASS_TYPE_NOT_FOUND', async () => {
    const { c } = await setup();
    for (const [method, path, body] of [
      ['PUT', '/api/admin/class-types/999', { name: 'Mat', color: 'sage' }],
      ['POST', '/api/admin/class-types/999/close', {}],
      ['POST', '/api/admin/class-types/abc/reopen', {}],
    ]) {
      const res = await c.request(method, path, body);
      assert.equal(res.status, 404, path);
      assert.equal(res.body.error.code, 'CLASS_TYPE_NOT_FOUND', path);
    }
  });

  test('instructor can list but not write', async () => {
    const studio = await createStudio();
    const id = await createClassType(studio);
    const c = await clientFor(await createInstructor(studio, { branchIds: [await defaultBranchId(studio)] }));
    assert.equal((await c.request('GET', '/api/admin/class-types')).status, 200);
    for (const [method, path, body] of [
      ['POST', '/api/admin/class-types', { name: 'Mat', color: 'sage' }],
      ['PUT', `/api/admin/class-types/${id}`, { name: 'Mat', color: 'sage' }],
      ['POST', `/api/admin/class-types/${id}/close`, {}],
      ['POST', `/api/admin/class-types/${id}/reopen`, {}],
    ]) {
      assert.equal((await c.request(method, path, body)).status, 403, `${method} ${path}`);
    }
  });

  test('every colour key is accepted by the database', async () => {
    const { c } = await setup();
    assert.equal(CLASS_TYPE_COLORS.length, 8);
    for (const [i, color] of CLASS_TYPE_COLORS.entries()) {
      const res = await create(c, { name: `Tür ${i + 1}`, color });
      assert.equal(res.status, 201, color);
    }
  });
});
