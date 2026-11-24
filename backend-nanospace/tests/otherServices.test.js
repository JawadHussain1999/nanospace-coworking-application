const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getBranchScope,
  readProviderInput,
  serializeProvider,
} = require('../src/routes/otherServices.routes');

test('service providers require a name and category and trim stored text', () => {
  assert.throws(() => readProviderInput({ category: 'Catering' }), /name is required/);
  assert.throws(() => readProviderInput({ name: 'Provider' }), /category is required/);
  assert.deepEqual(readProviderInput({
    name: '  City Catering  ',
    category: '  Catering ',
    description: '  Events and office meals  ',
  }), {
    name: 'City Catering',
    category: 'Catering',
    description: 'Events and office meals',
    phone: null,
    email: null,
    website: null,
    serviceArea: null,
  });
});

test('service provider contact values are validated and length limited', () => {
  const validProvider = { name: 'Design Co', category: 'Interior Design' };
  assert.throws(() => readProviderInput({ ...validProvider, email: 'not-an-email' }), /valid email/);
  assert.throws(() => readProviderInput({ ...validProvider, website: 'javascript:alert(1)' }), /http:\/\/ or https:\/\//);
  assert.throws(() => readProviderInput({ ...validProvider, name: 'x'.repeat(181) }), /180 characters/);
});

test('branch administrators only receive global and their branch service listings', () => {
  assert.deepEqual(getBranchScope({ role: 'SUPER_ADMIN' }), { sql: '', params: [] });
  assert.deepEqual(getBranchScope({ role: 'CUSTOMER', branch_id: 'branch-id' }), {
    sql: ' AND (service.branch_id IS NULL OR service.branch_id = $1)',
    params: ['branch-id'],
  });
  assert.deepEqual(getBranchScope({ role: 'CUSTOMER', branch_id: 'branch-id' }, 2), {
    sql: ' AND (service.branch_id IS NULL OR service.branch_id = $2)',
    params: ['branch-id'],
  });
});

test('provider contact data is omitted from directory responses until unlocked', () => {
  const provider = {
    id: 'provider-id',
    name: 'Design Co',
    phone: '+91 98765 43210',
    email: 'contact@design.example',
    website: 'https://design.example',
  };
  const locked = serializeProvider(provider, false);
  assert.equal(locked.phone, null);
  assert.equal(locked.email, null);
  assert.equal(locked.website, null);
  assert.equal(locked.hasContactDetails, true);
  assert.equal(JSON.stringify(locked).includes(provider.phone), false);
  assert.equal(JSON.stringify(locked).includes(provider.email), false);
  assert.equal(JSON.stringify(locked).includes(provider.website), false);

  const unlocked = serializeProvider(provider, true);
  assert.equal(unlocked.phone, provider.phone);
  assert.equal(unlocked.email, provider.email);
  assert.equal(unlocked.website, provider.website);
});
