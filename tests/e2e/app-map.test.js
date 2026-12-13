import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const registrySource = readFileSync(path.join(here, '../../src/components/events/registry.js'), 'utf8');
const generalRegistrySource = readFileSync(path.join(here, '../../src/components/general/generalToolRegistry.js'), 'utf8');
const appMap = JSON.parse(readFileSync(path.join(here, 'app-map.json'), 'utf8'));

function parseRegistry(source) {
  const events = {};
  const eventKeys = [...source.matchAll(/^ {2}([\w]+): (overview\(\{|{)/gm)];
  for (let i = 0; i < eventKeys.length; i += 1) {
    const id = eventKeys[i][1];
    const start = eventKeys[i].index + eventKeys[i][0].length;
    const end = eventKeys[i + 1] ? eventKeys[i + 1].index : source.length;
    const body = source.slice(start, end);
    const moduleIds = [...body.matchAll(/id: '([^']+)'/g)].map((match) => match[1]);
    events[id] = new Set(moduleIds);
  }
  return events;
}

test('app-map.json event codes match the registry exactly', () => {
  const registryEvents = parseRegistry(registrySource);
  const mapped = appMap.events.map((entry) => entry.code).sort();
  const registered = Object.keys(registryEvents).sort();
  assert.deepEqual(mapped, registered, 'event codes in app-map.json differ from registry.js');
});

test('app-map.json module ids match the registry exactly', () => {
  const registryEvents = parseRegistry(registrySource);
  for (const entry of appMap.events) {
    const registered = [...registryEvents[entry.code]].sort();
    const mapped = entry.modules.map((module) => module.id).sort();
    assert.deepEqual(mapped, registered, `module ids for ${entry.code} differ from registry.js`);
    assert.ok(entry.label.length > 0, `event ${entry.code} needs a label`);
    for (const module of entry.modules) {
      assert.ok(module.label.length > 0, `module ${entry.code}/${module.id} needs a label`);
      assert.ok(module.expectText.length > 0, `module ${entry.code}/${module.id} needs expectText`);
    }
  }
});

test('app-map.json general tools match the general registry exactly', () => {
  const registered = [...generalRegistrySource.matchAll(/id: '([^']+)'/g)].map((match) => match[1]).sort();
  const mapped = appMap.generalTools.map((tool) => tool.id).sort();
  assert.deepEqual(mapped, registered, 'general tool ids in app-map.json differ from generalToolRegistry.js');
  for (const tool of appMap.generalTools) {
    assert.ok(tool.label.length > 0, `general tool ${tool.id} needs a label`);
    assert.ok(tool.expectText.length > 0, `general tool ${tool.id} needs expectText`);
  }
});

// A `requiresAuth` tool renders the AuthRequired gate for a guest, so the map
// has to say so: the browser guard asserts the gate for those tools and the
// tool body for the rest. Without this the two can silently disagree.
test('app-map.json requiresAuth flags match the general registry', () => {
  for (const tool of appMap.generalTools) {
    const anchor = generalRegistrySource.indexOf(`id: '${tool.id}'`);
    assert.notEqual(anchor, -1, `general registry is missing ${tool.id}`);
    const nextEntry = generalRegistrySource.indexOf('Object.freeze({', anchor);
    const block = generalRegistrySource.slice(anchor, nextEntry === -1 ? undefined : nextEntry);
    const flag = block.match(/requiresAuth: (true|false)/);
    assert.ok(flag, `general registry entry ${tool.id} needs an explicit requiresAuth`);
    assert.equal(
      tool.requiresAuth,
      flag[1] === 'true',
      `app-map.json requiresAuth for ${tool.id} must match generalToolRegistry.js`
    );
  }
});
