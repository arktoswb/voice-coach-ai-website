// Runs before each test file: tests reach no network. A test that calls the service puts
// a stand-in in place of fetch, and a call that outlives its test, once the stand-in is
// gone, ends here. The service of a developer may be running at the configured address.

globalThis.fetch = (input) => {
  console.error(`a test called the network: ${input instanceof Request ? input.url : String(input)}`);
  return Promise.reject(new TypeError("tests reach no network"));
};

// jsdom has no layout, so nothing changes its size. Elements are 0 wide, which is the narrow app.
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
