// Preview-only compatibility for the host's keyboard capture listener.
// Native KeyboardEvent/MouseEvent implementations take precedence unchanged.
if (typeof Event !== 'undefined' && !('getModifierState' in Event.prototype)) {
  Object.defineProperty(Event.prototype, 'getModifierState', {
    configurable: true,
    writable: true,
    value: function (key) {
      var flags = { Alt: 'altKey', Control: 'ctrlKey', Meta: 'metaKey', Shift: 'shiftKey' };
      return Object.prototype.hasOwnProperty.call(flags, key) ? this[flags[key]] === true : false;
    },
  });
}
