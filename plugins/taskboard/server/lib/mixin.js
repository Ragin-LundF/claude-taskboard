'use strict';
/**
 * Adds methods from plain objects to a class, the way a class body would (not enumerable).
 * Lets a big class keep its fields in one file and its methods in files by topic.
 */

function mixin(cls, ...parts) {
  for (const methods of parts) {
    for (const [name, fn] of Object.entries(methods)) {
      if (Object.prototype.hasOwnProperty.call(cls.prototype, name)) throw new Error(`${cls.name}.${name} is defined twice`);
      Object.defineProperty(cls.prototype, name, { value: fn, writable: true, configurable: true, enumerable: false });
    }
  }
}

module.exports = { mixin };
