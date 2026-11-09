process.env.MONGOMS_TIMEOUT_MS = '600000'; // increase timeout to allow binary download (~10 minutes)

// NOTE: there is intentionally no global afterEach that wipes every
// collection. Suites own their data lifecycle (most seed fixtures once in
// beforeAll and reset only their mutable collections in beforeEach); a
// blanket wipe after each test deleted those beforeAll fixtures and broke
// every test after the first one in ~5 suites.
