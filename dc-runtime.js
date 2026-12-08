/*
 * dc-runtime.js — a tiny renderer for Pinup's screen files (src/*.dc.html).
 *
 * The screens are written as HTML templates with {{holes}}, <sc-if>, <sc-for>
 * and <dc-import>, plus a `class Component extends DCLogic` that holds state
 * and returns the hole values from renderVals(). This file turns those into a
 * live page: it builds the DOM once and, on every setState, updates only the
 * attributes, text and blocks whose values changed (so focus, typing and CSS
 * animations are not reset).
 */
(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const HOLE = /{{([\s\S]*?)}}/g;
  const definitions = {};

  // ---------- holes ----------
  function parseParts(str) {
    const parts = [];
    let last = 0, m;
    HOLE.lastIndex = 0;
    while ((m = HOLE.exec(str))) {
      if (m.index > last) parts.push(str.slice(last, m.index));
      parts.push({ expr: m[1].trim() });
      last = m.index + m[0].length;
    }
    if (last < str.length) parts.push(str.slice(last));
    return parts;
  }

  function evalExpr(expr, scope) {
    if (expr === 'true') return true;
    if (expr === 'false') return false;
    if (expr === 'null') return null;
    if (expr === 'undefined' || expr === '') return undefined;
    if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);
    if (/^(['"]).*\1$/.test(expr)) return expr.slice(1, -1);
    const path = expr.split('.');
    let v = scope[path[0]];
    for (let i = 1; i < path.length && v != null; i++) v = v[path[i]];
    return v;
  }

  function evalParts(parts, scope) {
    if (parts.length === 1 && typeof parts[0] !== 'string') return evalExpr(parts[0].expr, scope);
    let out = '';
    for (const p of parts) {
      if (typeof p === 'string') out += p;
      else { const v = evalExpr(p.expr, scope); out += v == null || v === false ? '' : String(v); }
    }
    return out;
  }

  const hasHole = (s) => s.indexOf('{{') >= 0;

  // ---------- compile template nodes once ----------
  function compileChildren(parent) {
    const out = [];
    for (const n of Array.from(parent.childNodes)) {
      const c = compile(n);
      if (c) out.push(c);
    }
    return out;
  }

  function compile(node) {
    if (node.nodeType === 3) {
      const t = node.nodeValue;
      return hasHole(t) ? { kind: 'text', parts: parseParts(t) } : { kind: 'static-text', text: t };
    }
    if (node.nodeType !== 1) return null;
    const tag = node.localName;
    if (tag === 'helmet') return null;
    if (tag === 'sc-if') {
      return { kind: 'if', parts: parseParts(node.getAttribute('value') || ''), children: compileChildren(node) };
    }
    if (tag === 'sc-for') {
      return { kind: 'for', parts: parseParts(node.getAttribute('list') || ''), as: node.getAttribute('as') || 'item', children: compileChildren(node) };
    }
    if (tag === 'dc-import') {
      const props = [];
      for (const a of Array.from(node.attributes)) {
        if (a.name === 'name' || a.name.indexOf('hint-') === 0) continue;
        props.push({ name: a.name, parts: parseParts(a.value) });
      }
      return { kind: 'import', name: node.getAttribute('name'), props: props };
    }
    const shell = node.cloneNode(false);
    const dyn = [], events = [];
    let ref = null;
    for (const a of Array.from(node.attributes)) {
      const name = a.name;
      if (name.indexOf('hint-') === 0) { shell.removeAttribute(name); continue; }
      if (name === 'ref') { ref = parseParts(a.value); shell.removeAttribute(name); continue; }
      if (/^on[a-z]+$/.test(name) && hasHole(a.value)) {
        let type = name.slice(2);
        if (type === 'doubleclick') type = 'dblclick';
        const it = (node.getAttribute('type') || '').toLowerCase();
        if (type === 'change' && (tag === 'textarea' || (tag === 'input' && ['text', 'url', 'search', 'email', 'number', 'password', ''].indexOf(it) >= 0))) type = 'input';
        events.push({ type: type, parts: parseParts(a.value) });
        shell.removeAttribute(name);
        continue;
      }
      if (hasHole(a.value)) { dyn.push({ name: name, parts: parseParts(a.value) }); shell.removeAttribute(name); }
    }
    return { kind: 'el', shell: shell, dyn: dyn, events: events, ref: ref, children: compileChildren(node) };
  }

  // ---------- attribute writing ----------
  function setAttr(el, name, v, mem) {
    if (mem[name] === v && name !== 'value' && name !== 'checked') return;
    mem[name] = v;
    if (name === 'value' && 'value' in el && el.namespaceURI !== SVG_NS) {
      const s = v == null ? '' : String(v);
      if (el.value !== s) el.value = s;
      return;
    }
    if (name === 'checked' && 'checked' in el) { el.checked = !!v; return; }
    const aria = name.indexOf('aria-') === 0;
    if (v === false || v == null) { if (aria && v === false) el.setAttribute(name, 'false'); else el.removeAttribute(name); return; }
    if (v === true) { el.setAttribute(name, aria ? 'true' : ''); return; }
    el.setAttribute(name, String(v));
  }

  // ---------- blocks ----------
  // Every block has nodes() (its current DOM nodes, in order), update(scope), destroy().
  function mountList(list, scope, host) {
    const blocks = list.map((c) => mount(c, scope, host));
    return {
      nodes: () => { const out = []; for (const b of blocks) out.push.apply(out, b.nodes()); return out; },
      update: (s) => { for (const b of blocks) b.update(s); },
      destroy: () => { for (const b of blocks) b.destroy(); }
    };
  }

  function mount(c, scope, host) {
    switch (c.kind) {
      case 'static-text': {
        const t = document.createTextNode(c.text);
        return { nodes: () => [t], update: () => {}, destroy: () => {} };
      }
      case 'text': {
        const t = document.createTextNode('');
        let last;
        const update = (s) => { const v = evalParts(c.parts, s); const str = v == null || v === false ? '' : String(v); if (str !== last) { last = str; t.nodeValue = str; } };
        update(scope);
        return { nodes: () => [t], update: update, destroy: () => {} };
      }
      case 'el': return mountElement(c, scope, host);
      case 'if': return mountIf(c, scope, host);
      case 'for': return mountFor(c, scope, host);
      case 'import': return mountImport(c, scope, host);
    }
    throw new Error('unknown block ' + c.kind);
  }

  function appendNodes(parent, block) { for (const n of block.nodes()) parent.appendChild(n); }

  function mountElement(c, scope, host) {
    const el = c.shell.cloneNode(false);
    const mem = {};
    const handlers = {};
    for (const ev of c.events) {
      el.addEventListener(ev.type, (e) => { const h = handlers[ev.type]; if (typeof h === 'function') h(e); });
    }
    const kids = mountList(c.children, scope, host);
    appendNodes(el, kids);
    let refFn = null;
    const update = (s) => {
      for (const d of c.dyn) setAttr(el, d.name, evalParts(d.parts, s), mem);
      for (const ev of c.events) handlers[ev.type] = evalParts(ev.parts, s);
      if (c.ref) refFn = evalParts(c.ref, s);
      kids.update(s);
    };
    // attributes first so children (like <option>) see them; refs after the element exists
    for (const d of c.dyn) setAttr(el, d.name, evalParts(d.parts, scope), mem);
    for (const ev of c.events) handlers[ev.type] = evalParts(ev.parts, scope);
    if (c.ref) { refFn = evalParts(c.ref, scope); if (typeof refFn === 'function') host.afterMount.push(() => refFn(el)); }
    return {
      nodes: () => [el],
      update: update,
      destroy: () => { kids.destroy(); if (typeof refFn === 'function') refFn(null); }
    };
  }

  function mountIf(c, scope, host) {
    const anchor = document.createComment('if');
    let inner = null;
    const open = (s) => { inner = mountList(c.children, s, host); };
    if (evalParts(c.parts, scope)) open(scope);
    return {
      nodes: () => (inner ? inner.nodes().concat([anchor]) : [anchor]),
      update: (s) => {
        const on = !!evalParts(c.parts, s);
        if (on && !inner) {
          open(s);
          const parent = anchor.parentNode;
          for (const n of inner.nodes()) parent.insertBefore(n, anchor);
          host.flushMounts();
        } else if (!on && inner) {
          const ns = inner.nodes();
          inner.destroy();
          for (const n of ns) if (n.parentNode) n.parentNode.removeChild(n);
          inner = null;
        } else if (inner) inner.update(s);
      },
      destroy: () => { if (inner) inner.destroy(); }
    };
  }

  function itemScope(scope, as, item, i) {
    const s = Object.create(scope);
    s[as] = item;
    s.$index = i;
    return s;
  }

  function mountFor(c, scope, host) {
    const anchor = document.createComment('for');
    const items = [];
    const list0 = evalParts(c.parts, scope) || [];
    list0.forEach((it, i) => items.push(mountList(c.children, itemScope(scope, c.as, it, i), host)));
    return {
      nodes: () => { const out = []; for (const b of items) out.push.apply(out, b.nodes()); out.push(anchor); return out; },
      update: (s) => {
        const list = evalParts(c.parts, s) || [];
        const parent = anchor.parentNode;
        for (let i = 0; i < list.length; i++) {
          const sc = itemScope(s, c.as, list[i], i);
          if (i < items.length) items[i].update(sc);
          else {
            const b = mountList(c.children, sc, host);
            items.push(b);
            for (const n of b.nodes()) parent.insertBefore(n, anchor);
          }
        }
        while (items.length > list.length) {
          const b = items.pop();
          const ns = b.nodes();
          b.destroy();
          for (const n of ns) if (n.parentNode) n.parentNode.removeChild(n);
        }
        host.flushMounts();
      },
      destroy: () => { for (const b of items) b.destroy(); }
    };
  }

  function mountImport(c, scope, host) {
    const def = definitions[c.name];
    if (!def) throw new Error('dc-import: no component named ' + c.name);
    const readProps = (s) => { const p = Object.assign({}, def.defaults); for (const a of c.props) p[a.name] = evalParts(a.parts, s); return p; };
    const inst = createInstance(def, readProps(scope));
    host.afterMount.push(() => inst.didMount());
    return {
      nodes: () => inst.root.nodes(),
      update: (s) => { inst.setProps(readProps(s)); },
      destroy: () => inst.destroy()
    };
  }

  // ---------- components ----------
  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(patch, cb) {
      const p = typeof patch === 'function' ? patch(this.state, this.props) : patch;
      if (p) this.state = Object.assign({}, this.state, p);
      if (this.__dc) this.__dc.schedule(cb);
    }
    forceUpdate(cb) { if (this.__dc) this.__dc.schedule(cb); }
    renderVals() { return {}; }
  }

  function createInstance(def, props) {
    const logic = new def.Component(props);
    logic.props = props;
    const host = {
      afterMount: [],
      flushMounts: () => { const q = host.afterMount; host.afterMount = []; for (const f of q) f(); }
    };
    let scheduled = false, cbs = [];
    const inst = {
      logic: logic,
      root: null,
      render: () => { inst.root.update(logic.renderVals() || {}); host.flushMounts(); },
      schedule: (cb) => {
        if (cb) cbs.push(cb);
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(() => {
          scheduled = false;
          inst.render();
          const q = cbs; cbs = [];
          for (const f of q) f();
        });
      },
      setProps: (p) => { logic.props = p; inst.render(); },
      didMount: () => { host.flushMounts(); if (logic.componentDidMount) logic.componentDidMount(); },
      destroy: () => { if (logic.componentWillUnmount) logic.componentWillUnmount(); inst.root.destroy(); }
    };
    logic.__dc = inst;
    inst.root = mountList(def.compiled, logic.renderVals() || {}, host);
    return inst;
  }

  // ---------- public API ----------
  const DC = {
    DCLogic: DCLogic,
    /** Register a component: its <template> id, a factory returning the Component class, and default props. */
    define(name, templateId, factory, defaults) {
      const tpl = document.getElementById(templateId);
      const frag = tpl.content;
      // <helmet> holds fonts and global CSS: move it into <head> once
      const helmet = frag.querySelector('helmet');
      if (helmet) for (const n of Array.from(helmet.childNodes)) if (n.nodeType === 1) document.head.appendChild(n.cloneNode(true));
      definitions[name] = { compiled: compileChildren(frag), Component: factory(DCLogic), defaults: defaults || {} };
    },
    /** Mount a registered component into an element. */
    mount(name, target, props) {
      const def = definitions[name];
      const inst = createInstance(def, Object.assign({}, def.defaults, props || {}));
      for (const n of inst.root.nodes()) target.appendChild(n);
      inst.didMount();
      window.addEventListener('pagehide', () => inst.destroy());
      return inst;
    }
  };
  window.DC = DC;
})();
