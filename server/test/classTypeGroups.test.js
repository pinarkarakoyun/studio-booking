import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import {
  createAdmin, createClassType, createCustomer, createGroup, createInstructor, createSession, createSessionToday,
  createStudio, defaultBranchId, pool, resetDb, setGroupInstructor,
} from './helpers.js';
import { clientFor, useServer } from './http.js';

// Grup ve ek dersin türü; ders ve grup cevaplarındaki classType alanı (tasarım: 2026-11-30-class-types).
useServer();
after(() => pool.end());
beforeEach(resetDb);

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
const groupBody = (overrides = {}) => ({
  name: 'Her gün sabah', weekdays: ALL_DAYS, startTime: '09:00', durationMinutes: 50, capacity: 8, ...overrides,
});

async function setup() {
  const studio = await createStudio();
  const c = await clientFor(await createAdmin(studio));
  const reformer = await createClassType(studio, { name: 'Reformer', color: 'sage' });
  return { studio, c, reformer };
}

async function day(n) {
  const { rows: [row] } = await pool.query(`SELECT ((now() AT TIME ZONE 'Europe/Istanbul')::date + $1::int)::text AS d`, [n]);
  return row.d;
}

const groupFromList = async (c, id) => (await c.request('GET', '/api/admin/groups')).body.groups.find((g) => g.id === id);

describe('class type on groups', () => {
  test('creates a group with a class type and lists it', async () => {
    const { c, reformer } = await setup();
    const res = await c.request('POST', '/api/admin/groups', groupBody({ classTypeId: reformer }));
    assert.equal(res.status, 201);
    const group = await groupFromList(c, res.body.groupId);
    assert.deepEqual(group.classType, { id: reformer, name: 'Reformer', color: 'sage' });
    assert.deepEqual((await c.request('GET', `/api/admin/groups/${res.body.groupId}`)).body.group.classType, group.classType);
  });

  test('group without classTypeId stays untyped', async () => {
    const { c } = await setup();
    const res = await c.request('POST', '/api/admin/groups', groupBody());
    assert.equal((await groupFromList(c, res.body.groupId)).classType, null);
  });

  test('classTypeId null removes the type', async () => {
    const { c, reformer } = await setup();
    const { body } = await c.request('POST', '/api/admin/groups', groupBody({ classTypeId: reformer }));
    const res = await c.request('PUT', `/api/admin/groups/${body.groupId}`, groupBody({ classTypeId: null }));
    assert.equal(res.status, 200);
    assert.equal((await groupFromList(c, body.groupId)).classType, null);
  });

  test('PUT without classTypeId keeps the type', async () => {
    const { c, reformer } = await setup();
    const { body } = await c.request('POST', '/api/admin/groups', groupBody({ classTypeId: reformer }));
    await c.request('PUT', `/api/admin/groups/${body.groupId}`, groupBody({ capacity: 9 }));
    assert.equal((await groupFromList(c, body.groupId)).classType.id, reformer);
  });

  test("another studio's type and malformed ids are refused", async () => {
    const { c } = await setup();
    const other = await createStudio();
    const foreign = await createClassType(other, { name: 'Yabancı' });
    for (const classTypeId of [foreign, 'x', -1, 1.5]) {
      const res = await c.request('POST', '/api/admin/groups', groupBody({ classTypeId }));
      assert.equal(res.status, 404, String(classTypeId));
      assert.equal(res.body.error.code, 'CLASS_TYPE_NOT_FOUND', String(classTypeId));
    }
    const { rows } = await pool.query('SELECT 1 FROM groups');
    assert.equal(rows.length, 0);
  });

  test('a closed type cannot be chosen', async () => {
    const { studio, c } = await setup();
    const closed = await createClassType(studio, { name: 'Step', isActive: false });
    const res = await c.request('POST', '/api/admin/groups', groupBody({ classTypeId: closed }));
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'CLASS_TYPE_CLOSED');
  });

  test('editing a group keeps its closed type', async () => {
    const { c, reformer } = await setup();
    const { body } = await c.request('POST', '/api/admin/groups', groupBody({ classTypeId: reformer }));
    await pool.query('UPDATE class_types SET is_active = false WHERE id = $1', [reformer]);
    const res = await c.request('PUT', `/api/admin/groups/${body.groupId}`, groupBody({ capacity: 9, classTypeId: reformer }));
    assert.equal(res.status, 200);
    const group = await groupFromList(c, body.groupId);
    assert.equal(group.classType.id, reformer);
    assert.equal(group.capacity, 9);
  });
});

describe('class type on sessions', () => {
  test('extra session takes a class type and members see it', async () => {
    const { studio, c, reformer } = await setup();
    const res = await c.request('POST', '/api/admin/extra-sessions', {
      date: await day(3), startTime: '10:00', durationMinutes: 50, capacity: 6, classTypeId: reformer,
      branchId: await defaultBranchId(studio),
    });
    assert.equal(res.status, 201);
    const member = await clientFor(await createCustomer(studio));
    const { body } = await member.request('GET', '/api/sessions');
    const extra = body.sessions.find((s) => s.kind === 'extra');
    assert.deepEqual(extra.classType, { id: reformer, name: 'Reformer', color: 'sage' });
  });

  test('extra session refuses a closed type', async () => {
    const { studio, c } = await setup();
    const closed = await createClassType(studio, { name: 'Step', isActive: false });
    const res = await c.request('POST', '/api/admin/extra-sessions', {
      date: await day(3), startTime: '10:00', durationMinutes: 50, capacity: 6, classTypeId: closed,
      branchId: await defaultBranchId(studio),
    });
    assert.equal(res.body.error.code, 'CLASS_TYPE_CLOSED');
  });

  test('instructor today list carries classType', async () => {
    const { studio, reformer } = await setup();
    const branch = await defaultBranchId(studio);
    const instructor = await createInstructor(studio, { branchIds: [branch] });
    const group = await createGroup(studio);
    await pool.query('UPDATE groups SET class_type_id = $2 WHERE id = $1', [group, reformer]);
    await setGroupInstructor(group, instructor);
    const session = await createSessionToday(group, '23:30');
    const { body } = await (await clientFor(instructor)).request('GET', '/api/admin/today');
    assert.deepEqual(body.sessions.find((s) => s.id === session).classType, { id: reformer, name: 'Reformer', color: 'sage' });
  });

  test('roster carries classType', async () => {
    const { studio, c, reformer } = await setup();
    const group = await createGroup(studio);
    await pool.query('UPDATE groups SET class_type_id = $2 WHERE id = $1', [group, reformer]);
    const session = await createSession(group, 30);
    const { body } = await c.request('GET', `/api/admin/sessions/${session}`);
    assert.equal(body.session.classType.name, 'Reformer');
  });

  test('member sessions carry classType or null', async () => {
    const { studio, reformer } = await setup();
    const typed = await createGroup(studio);
    const plain = await createGroup(studio);
    await pool.query('UPDATE groups SET class_type_id = $2 WHERE id = $1', [typed, reformer]);
    const typedSession = await createSession(typed, 30);
    const plainSession = await createSession(plain, 30);
    const member = await clientFor(await createCustomer(studio, typed));
    const mine = (await member.request('GET', '/api/me/sessions')).body.sessions;
    assert.equal(mine.find((s) => s.id === typedSession).classType.name, 'Reformer');
    const bookable = (await member.request('GET', '/api/sessions')).body.sessions;
    assert.equal(bookable.find((s) => s.id === plainSession).classType, null);
  });
});
