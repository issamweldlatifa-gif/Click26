export function requireReferenceAdminCredentials() {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Reference integration tests only run with NODE_ENV=test.');
  }
  const email = process.env.C26_REFERENCE_TEST_ADMIN_EMAIL;
  const password = process.env.C26_REFERENCE_TEST_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error('Set C26_REFERENCE_TEST_ADMIN_EMAIL and C26_REFERENCE_TEST_ADMIN_PASSWORD to a dedicated disposable test account.');
  }
  return { email, password };
}
