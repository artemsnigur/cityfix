// Checks firestore.rules in the local Firestore emulator, with the same reads and writes as the app.
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  arrayUnion, collection, deleteField, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';

const DAY = 24 * 3_600_000;
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-cityfix',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(() => env.cleanup());

const emails = {
  ana: 'ana@cm-coimbra.pt', rui: 'rui@example.com', eva: 'eva@example.com', marta: 'marta@example.com',
};
const as = (id, token = {}) =>
  env.authenticatedContext(id, { email: emails[id], email_verified: true, ...token }).firestore();
const visitor = () => env.unauthenticatedContext().firestore();

const profile = (id, role, status, nif) => ({ id, role, status, nif, email: emails[id], phone: '912345678' });
const ticket = (id, changes = {}) => ({
  id, authorId: 'rui', categoryId: 'cat-roads', incidentType: 'DAMAGE', lifecycleState: 'OPEN', publicScope: true,
  description: 'Pothole', media: [], followerIds: [], createdAt: 1, updatedAt: 1, resolvedAt: null, ...changes,
});
const publicCopy = (id, changes = {}) => ({
  id, categoryId: 'cat-roads', incidentType: 'DAMAGE', lifecycleState: 'OPEN', thumbnailBase64: null,
  approxLocation: { latitude: 40.21, longitude: -8.42 }, createdAt: 1, resolvedAt: null, ...changes,
});

/** Ana is an operator, Rui and Eva are active citizens, Marta is waiting for activation. */
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users/ana'), profile('ana', 'OPERATOR', 'ACTIVE', '1'));
    await setDoc(doc(db, 'users/rui'), profile('rui', 'CITIZEN', 'ACTIVE', '2'));
    await setDoc(doc(db, 'users/eva'), profile('eva', 'CITIZEN', 'ACTIVE', '3'));
    await setDoc(doc(db, 'users/marta'), profile('marta', 'CITIZEN', 'PENDING', '4'));
    await setDoc(doc(db, 'nifs/CITIZEN_2'), { uid: 'rui' });
    await setDoc(doc(db, 'categories/cat-roads'), { id: 'cat-roads', name: 'Roads', active: true });
    await setDoc(doc(db, 'tickets/t1'), ticket('t1'));
    await setDoc(doc(db, 'publicTickets/t1'), publicCopy('t1'));
    await setDoc(doc(db, 'tickets/t1/media/m1'), { id: 'm1' });
    await setDoc(doc(db, 'tickets/private'), ticket('private', { publicScope: false }));
    await setDoc(doc(db, 'tickets/private/media/m2'), { id: 'm2' });
  });
});

function register(db, id, user, nifUid = id) {
  const batch = writeBatch(db);
  batch.set(doc(db, `nifs/${user.role}_${user.nif}`), { uid: nifUid });
  batch.set(doc(db, `users/${id}`), user);
  return batch.commit();
}

function move(db, id, to, uid, { isPublic = true, resolvedAt } = {}) {
  const changes = { lifecycleState: to, ...(resolvedAt === undefined ? {} : { resolvedAt }) };
  const batch = writeBatch(db);
  batch.update(doc(db, `tickets/${id}`), { ...changes, updatedAt: Date.now() });
  batch.set(doc(db, `tickets/${id}/history/${to}-${Date.now()}`), { to, byUid: uid, at: Date.now() });
  if (isPublic) batch.update(doc(db, `publicTickets/${id}`), changes);
  return batch.commit();
}

test('visitors read categories, public tickets and their photos, and nothing else', async () => {
  const db = visitor();
  await assertSucceeds(getDocs(collection(db, 'categories')));
  await assertSucceeds(getDocs(collection(db, 'publicTickets')));
  await assertSucceeds(getDocs(collection(db, 'tickets/t1/media')));
  await assertFails(getDocs(collection(db, 'tickets/private/media')));
  await assertFails(getDoc(doc(db, 'tickets/t1')));
  await assertFails(getDoc(doc(db, 'users/rui')));
  await assertFails(setDoc(doc(db, 'publicTickets/x'), publicCopy('x')));
});

test('a citizen reads only their own profile, an operator reads all', async () => {
  await assertSucceeds(getDoc(doc(as('rui'), 'users/rui')));
  await assertFails(getDoc(doc(as('rui'), 'users/eva')));
  await assertFails(getDocs(collection(as('rui'), 'users')));
  await assertSucceeds(getDocs(query(collection(as('ana'), 'users'),
    where('role', '==', 'CITIZEN'), where('status', '==', 'PENDING'))));
});

test('registration: citizens start as pending, operators need a municipal email', async () => {
  emails.leo = 'leo@example.com';
  const leo = as('leo', { email_verified: false });
  await assertFails(register(leo, 'leo', profile('leo', 'CITIZEN', 'ACTIVE', '9')));
  await assertFails(register(leo, 'leo', profile('leo', 'OPERATOR', 'ACTIVE', '9')));
  await assertSucceeds(register(leo, 'leo', profile('leo', 'CITIZEN', 'PENDING', '9')));

  emails.rita = 'rita@cm-coimbra.pt';
  await assertSucceeds(register(as('rita', { email_verified: false }), 'rita', profile('rita', 'OPERATOR', 'ACTIVE', '9')));
});

test('a tax number can be used once per role', async () => {
  emails.leo = 'leo@example.com';
  await assertFails(register(as('leo'), 'leo', profile('leo', 'CITIZEN', 'PENDING', '2')));
  await assertFails(setDoc(doc(as('leo'), 'users/leo'), profile('leo', 'CITIZEN', 'PENDING', '9'))); // without the nifs entry
});

test('an operator whose email is not confirmed has no rights', async () => {
  const db = as('ana', { email_verified: false });
  await assertFails(getDoc(doc(db, 'users/rui')));
  await assertFails(updateDoc(doc(db, 'users/marta'), { status: 'ACTIVE' }));
});

test('users edit their contact details but not their role or status', async () => {
  await assertSucceeds(updateDoc(doc(as('rui'), 'users/rui'), { phone: '239123456', fcmToken: 'x' }));
  await assertSucceeds(updateDoc(doc(as('rui'), 'users/rui'), { fcmToken: deleteField() }));
  await assertFails(updateDoc(doc(as('rui'), 'users/rui'), { role: 'OPERATOR' }));
  await assertFails(updateDoc(doc(as('marta'), 'users/marta'), { status: 'ACTIVE' }));
  await assertFails(updateDoc(doc(as('eva'), 'users/rui'), { phone: '1' }));
});

test('only operators activate citizens and edit categories', async () => {
  await assertSucceeds(updateDoc(doc(as('ana'), 'users/marta'), { status: 'ACTIVE' }));
  await assertFails(updateDoc(doc(as('ana'), 'users/marta'), { role: 'OPERATOR' }));
  await assertSucceeds(updateDoc(doc(as('ana'), 'categories/cat-roads'), { active: false }));
  await assertFails(updateDoc(doc(as('rui'), 'categories/cat-roads'), { active: true }));
});

test('an active citizen reports a problem; a pending one cannot', async () => {
  const report = (db, author, copy = {}) => {
    const batch = writeBatch(db);
    batch.set(doc(db, 'tickets/new'), ticket('new', { authorId: author }));
    batch.set(doc(db, 'tickets/new/history/h'), { to: 'OPEN', byUid: author });
    batch.set(doc(db, 'publicTickets/new'), publicCopy('new', copy));
    return batch.commit();
  };
  await assertFails(report(as('marta'), 'marta'));
  await assertFails(report(as('rui'), 'eva')); // in another person's name
  await assertFails(report(as('rui'), 'rui', { authorId: 'rui' })); // the public copy must not name the author
  await assertSucceeds(report(as('rui'), 'rui'));
  await assertSucceeds(updateDoc(doc(as('rui'), 'publicTickets/new'), { thumbnailBase64: 'x' }));
});

test('the lists of the app are allowed', async () => {
  const mine = collection(as('rui'), 'tickets');
  await assertSucceeds(getDocs(query(mine, where('authorId', '==', 'rui'))));
  await assertSucceeds(getDocs(query(mine, where('followerIds', 'array-contains', 'rui'))));
  await assertSucceeds(getDocs(query(mine, where('categoryId', '==', 'cat-roads'), where('incidentType', '==', 'DAMAGE'))));
  await assertSucceeds(getDocs(collection(as('ana'), 'tickets')));
  await assertFails(getDocs(collection(as('marta'), 'tickets')));
});

test('a second citizen joins a ticket, but only adds themselves', async () => {
  const ref = doc(as('eva'), 'tickets/t1');
  await assertFails(updateDoc(ref, { followerIds: arrayUnion('marta') }));
  await assertFails(updateDoc(ref, { description: 'changed' }));
  await assertSucceeds(updateDoc(ref, { media: arrayUnion({ id: 'm9' }), followerIds: arrayUnion('eva') }));
  await assertSucceeds(setDoc(doc(as('eva'), 'tickets/t1/media/m9'), { id: 'm9' }));
});

test('operators move a ticket through its states, in order', async () => {
  const db = as('ana');
  await assertFails(move(db, 't1', 'CLOSED', 'ana'));
  await assertSucceeds(move(db, 't1', 'IN_RESOLUTION', 'ana'));
  await assertSucceeds(updateDoc(doc(db, 'tickets/t1'), { operatorNearbyAt: 5 }));
  await assertSucceeds(move(db, 't1', 'RESOLVED', 'ana', { resolvedAt: Date.now() }));
  await assertSucceeds(move(db, 't1', 'CLOSED', 'ana'));
  await assertFails(move(db, 't1', 'OPEN', 'ana')); // closed is final
});

test('citizens ask for information and reopen within five days', async () => {
  await assertFails(move(as('rui'), 't1', 'IN_RESOLUTION', 'rui'));
  await assertFails(move(as('eva'), 't1', 'INFORMATION_REQUEST', 'eva')); // not Eva's ticket
  await assertSucceeds(move(as('rui'), 't1', 'INFORMATION_REQUEST', 'rui'));

  const resolvedDaysAgo = (days) => env.withSecurityRulesDisabled((c) =>
    updateDoc(doc(c.firestore(), 'tickets/t1'), { lifecycleState: 'RESOLVED', resolvedAt: Date.now() - days * DAY }));
  await resolvedDaysAgo(6);
  await assertFails(move(as('rui'), 't1', 'OPEN', 'rui', { resolvedAt: null }));
  await resolvedDaysAgo(4);
  await assertFails(move(as('rui'), 't1', 'CLOSED', 'rui'));
  await assertSucceeds(move(as('rui'), 't1', 'OPEN', 'rui', { resolvedAt: null }));
  await resolvedDaysAgo(6);
  await assertSucceeds(move(as('rui'), 't1', 'CLOSED', 'rui'));
});

test('messages are between the citizens of the ticket and the operators', async () => {
  const send = (id, role) => setDoc(doc(as(id), `tickets/t1/messages/${id}`), { senderUid: id, senderRole: role, text: 'Hi' });
  await assertSucceeds(send('rui', 'CITIZEN'));
  await assertSucceeds(send('ana', 'OPERATOR'));
  await assertFails(send('rui', 'OPERATOR')); // cannot pose as an operator
  await assertFails(send('eva', 'CITIZEN'));
  await assertSucceeds(getDocs(collection(as('rui'), 'tickets/t1/messages')));
  await assertFails(getDocs(collection(as('eva'), 'tickets/t1/messages')));
});
