// @ts-check

/** The component that owns an element, as the framework exposes it in development (Angular, React, Vue); nothing when it does not. Runs in the page. */
export const componentProbe = `function (el) {
  var out, name = function (type) { return type && (type.displayName || type.name) || undefined; };
  try {
    if (window.ng && window.ng.getOwningComponent) { var owner = window.ng.getOwningComponent(el); if (owner) return { framework: 'angular', name: owner.constructor && owner.constructor.name }; }
    var vue = el.__vueParentComponent;
    if (vue && vue.type) return { framework: 'vue', name: name(vue.type) || vue.type.__name, file: vue.type.__file };
    if (el.__vue__ && el.__vue__.$options) return { framework: 'vue', name: el.__vue__.$options.name, file: el.__vue__.$options.__file };
    var key = Object.keys(el).filter(function (item) { return item.indexOf('__reactFiber$') === 0; })[0];
    for (var fiber = key && el[key]; fiber && !out; fiber = fiber.return) {
      if (typeof fiber.type === 'function' || (fiber.type && typeof fiber.type === 'object')) out = { framework: 'react', name: name(fiber.type) || name(fiber.type.type) || name(fiber.type.render), file: fiber._debugSource && fiber._debugSource.fileName, line: fiber._debugSource && fiber._debugSource.lineNumber };
    }
  } catch (error) {}
  return out;
}`;
