// Tests for the spec checker, the page object and the registered assistant actions.
// Run: node --test "tests/*.test.mjs"   (Node 22 needs the quoted glob.)
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { App, SpecRules } from "../script.js";
import { registerActions } from "../site-actions.js";

const BASE = "http://localhost:8080";
const NETWORK = "agentweb_core";

/**
 * Helpers that load the published files and run actions through the real registry.
 */
class Harness {
  /**
   * Read a JSON file from the site folder.
   *
   * :param name: The file name.
   * :return: The parsed JSON.
   */
  static async json(name) {
    return JSON.parse(await readFile(new URL(`../${name}`, import.meta.url), "utf8"));
  }

  /**
   * Make a registry with the site's actions registered.
   *
   * :return: The registry.
   */
  static async registry() {
    const registry = new ActionRegistry();
    await registerActions({ register: registry.register.bind(registry, { base: BASE, network: NETWORK }) });
    return registry;
  }

  /**
   * Run a registered action by name and return its result.
   *
   * :param registry: The registry.
   * :param name: The action name.
   * :param args: The arguments.
   * :return: The first receipt's result.
   */
  static async run(registry, name, args) {
    const entry = registry.catalog({ base: BASE, network: NETWORK }).find((item) => item.name === name);
    assert.ok(entry, `${name} is registered`);
    const plan = registry.prepare({ kind: "action", action: entry.ref, arguments: args });
    const receipts = await registry.execute(plan, () => true, "test");
    return receipts[0].result;
  }
}

test("the example manifest passes every rule", () => {
  const result = SpecRules.check(SpecRules.EXAMPLE);
  assert.equal(result.ok, true);
  assert.equal(result.networkCount, 1);
});

test("invalid JSON and a non-object top level are refused", () => {
  assert.equal(SpecRules.check("{").problems[0].rule, "json");
  assert.equal(SpecRules.check("[]").problems[0].rule, "json");
  assert.equal(SpecRules.check("null").problems[0].rule, "json");
});

test("each rule reports its own problem", () => {
  const base = JSON.parse(SpecRules.EXAMPLE);
  const cases = [
    [{ ...base, networks: [] }, "networks"],
    [{ ...base, networks: [{ ...base.networks[0], front_man: "" }] }, "network.fields"],
    [{ ...base, networks: [{ ...base.networks[0], hocon: "./x.json" }] }, "network.fields"],
    [{ ...base, networks: [{ ...base.networks[0], name: "bad name" }] }, "network.name"],
    [{ ...base, networks: [base.networks[0], base.networks[0]] }, "network.unique"],
    [{ ...base, llm_router: { base_url: "http://insecure.example" } }, "router.https"],
    [{ ...base, allowed_peers: ["https://partner.example/path"] }, "peers.origins"],
    [{ ...base, allowed_peers: "https://partner.example" }, "peers.origins"],
  ];
  for (const [spec, rule] of cases) {
    const result = SpecRules.check(JSON.stringify(spec));
    assert.equal(result.ok, false, rule);
    assert.ok(result.problems.some((problem) => problem.rule === rule), `${rule} reported`);
  }
});

test("a peer origin on localhost over http is accepted", () => {
  const spec = { ...JSON.parse(SpecRules.EXAMPLE), allowed_peers: ["http://localhost:8080", "https://partner.example"] };
  assert.equal(SpecRules.check(JSON.stringify(spec)).ok, true);
});

test("the page object versions every change and clears a stale result", () => {
  App.start(null);
  const page = App.page;
  const start = page.getState().version;
  assert.equal(page.runCheck().ok, false, "empty box is refused");
  assert.equal(page.getState().version, start, "a refusal changes nothing");
  page.setSpec(SpecRules.EXAMPLE);
  const checked = page.runCheck();
  assert.equal(checked.lastCheck.ok, true);
  assert.equal(checked.version, start + 2);
  const edited = page.setSpec("{}");
  assert.equal(edited.lastCheck, null, "editing clears the old result");
  assert.equal(page.setSpec("x".repeat(SpecRules.MAX_LENGTH + 1)).ok, false);
  assert.equal(page.getState().spec, "{}", "a refused text keeps the old one");
  assert.equal(page.setSpec("x".repeat(SpecRules.MAX_LENGTH)).spec.length, SpecRules.MAX_LENGTH);
  assert.equal(page.clear().spec, "");
});

test("state returns copies, so a caller cannot change the page", () => {
  App.start(null);
  App.page.setSpec(SpecRules.EXAMPLE);
  App.page.runCheck();
  const state = App.page.getState();
  state.lastCheck.ok = false;
  state.rules.length = 0;
  assert.equal(App.page.getState().lastCheck.ok, true);
  assert.equal(App.page.getState().rules.length, SpecRules.RULES.length);
});

test("actions are registered, match the manifest and none is irreversible", async () => {
  const registry = await Harness.registry();
  const manifest = await Harness.json("agent-manifest.json");
  const entries = registry.catalog({ base: BASE, network: NETWORK });
  assert.deepEqual(entries.map((entry) => entry.name).sort(), [...manifest.actions.agentTools].sort());
  for (const entry of entries) {
    assert.notEqual(entry.effect, "irreversible", entry.name);
  }
});

test("the assistant can load, check and clear through the real registry", async () => {
  App.start(null);
  const registry = await Harness.registry();
  const bad = JSON.stringify({ networks: [{ name: "a b" }] });
  const loaded = await Harness.run(registry, "set_spec", { spec: bad });
  assert.equal(loaded.spec, bad);
  const checked = await Harness.run(registry, "run_check", {});
  assert.equal(checked.lastCheck.ok, false);
  assert.ok(checked.lastCheck.problems.length >= 3);
  const read = await Harness.run(registry, "get_site_state", {});
  assert.equal(read.version, checked.version, "a read changes nothing");
  const cleared = await Harness.run(registry, "clear_spec", {});
  assert.equal(cleared.spec, "");
  const refused = await Harness.run(registry, "run_check", {});
  assert.equal(refused.ok, false);
});

test("the built network file lists exactly the manifest's actions on its front agent", async () => {
  const network = await Harness.json(`${NETWORK}.network.json`);
  const manifest = await Harness.json("agent-manifest.json");
  const front = network.tools.find((tool) => tool.name === manifest.networks[0].front_man);
  assert.ok(front, "front agent exists");
  const wanted = manifest.actions.agentTools.map((name) => `website_${name}`).sort();
  assert.deepEqual([...front.tools].sort(), wanted);
});
