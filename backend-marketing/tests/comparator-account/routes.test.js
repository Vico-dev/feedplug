'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { registerComparatorAccountRoutes } = require('../../routes/comparator-account');

function createRouteRecorder() {
  const posts = new Map();
  const gets = new Map();
  const deletes = new Map();
  const patches = new Map();
  const puts = new Map();

  return {
    posts,
    gets,
    deletes,
    patches,
    puts,
    post(path, ...handlers) {
      posts.set(path, handlers);
    },
    get(path, ...handlers) {
      gets.set(path, handlers);
    },
    delete(path, ...handlers) {
      deletes.set(path, handlers);
    },
    patch(path, ...handlers) {
      patches.set(path, handlers);
    },
    put(path, ...handlers) {
      puts.set(path, handlers);
    },
  };
}

function deps(extra = {}) {
  return {
    getPrisma: () => null,
    getPrismaReady: () => true,
    sendMagicLinkEmail: null,
    ...extra,
  };
}

test('registerComparatorAccountRoutes place le shared limiter devant magic-link et verify', () => {
  const app = createRouteRecorder();
  const limiter = (_req, _res, next) => next();

  registerComparatorAccountRoutes(app, deps({ smartAuthLimiter: limiter }));

  assert.equal(app.posts.get('/api/v1/comparator/account/magic-link')[0], limiter);
  assert.equal(app.posts.get('/api/v1/comparator/account/verify')[0], limiter);
  assert.notEqual(app.gets.get('/api/v1/comparator/account/me')[0], limiter);
  assert.notEqual(app.posts.get('/api/v1/comparator/account/logout')[0], limiter);
});

test('registerComparatorAccountRoutes reste compatible sans limiter injecté', () => {
  const app = createRouteRecorder();

  registerComparatorAccountRoutes(app, deps());

  assert.equal(app.posts.get('/api/v1/comparator/account/magic-link').length, 1);
  assert.equal(app.posts.get('/api/v1/comparator/account/verify').length, 1);
});
