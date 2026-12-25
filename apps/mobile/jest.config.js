/** jest-expo runs the tests with the same Babel settings as the app. */
module.exports = {
  preset: 'jest-expo',
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  setupFiles: ['<rootDir>/test/setup.js'],
  testMatch: ['<rootDir>/test/**/*.test.{ts,tsx}'],
  // The first test also starts the whole app, which takes more than the usual five seconds on a busy machine.
  testTimeout: 60_000,
};
