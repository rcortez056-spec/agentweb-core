// AgentWeb Core page logic. One page object (App.page) holds the state. The page's own
// buttons and the assistant's actions both call its methods, so one set of rules applies.

/**
 * Structural checks for an agent-manifest.json. These are a few rules AgentWeb Core
 * applies itself. They are not the official Open Agentic Web conformance check.
 */
export class SpecRules {
  /**
   * The rules, in the order they run. Each has an id and a one-line description.
   */
  static RULES = [
    { id: "json", description: "The text is valid JSON and the top level is an object." },
    { id: "networks", description: "networks is a non-empty list." },
    { id: "network.fields", description: "Each network has a name, a front_man, a hocon file ending in .network.json, and a description." },
    { id: "network.name", description: "Each network name uses only letters, digits, _ and -." },
    { id: "network.unique", description: "Network names are unique." },
    { id: "router.https", description: "llm_router.base_url, when present, is an https URL." },
    { id: "peers.origins", description: "allowed_peers, when present, is a list of origins with no path." },
  ];

  /**
   * The largest spec text the page accepts, in characters.
   */
  static MAX_LENGTH = 20000;

  /**
   * A small manifest that passes every rule, for trying the checker.
   */
  static EXAMPLE = JSON.stringify({
    brand: "Example Assistant",
    networks: [
      {
        name: "example_network",
        front_man: "front_agent",
        hocon: "./example_network.network.json",
        description: "Answers questions about the example site.",
      },
    ],
    llm_router: { base_url: "https://api.otari.ai/api/v1" },
    allowed_peers: [],
  }, null, 2);

  /**
   * Check a spec text against every rule.
   *
   * :param text: The manifest text.
   * :return: An object with ok, networkCount and a problems list. Each problem has a
   *   rule id, a path and a message.
   */
  static check(text) {
    const problems = [];
    let spec = null;
    try {
      spec = JSON.parse(text);
    } catch (error) {
      return SpecRules.result(problems.concat(SpecRules.problem("json", "", `Not valid JSON: ${error.message}`)), 0);
    }
    if (spec === null || typeof spec !== "object" || Array.isArray(spec)) {
      return SpecRules.result(problems.concat(SpecRules.problem("json", "", "The top level must be a JSON object.")), 0);
    }
    const networks = Array.isArray(spec.networks) ? spec.networks : [];
    if (networks.length === 0) {
      problems.push(SpecRules.problem("networks", "networks", "networks must be a non-empty list."));
    }
    SpecRules.checkNetworks(networks, problems);
    SpecRules.checkRouter(spec.llm_router, problems);
    SpecRules.checkPeers(spec.allowed_peers, problems);
    return SpecRules.result(problems, networks.length);
  }

  /**
   * Check each network entry and the uniqueness of their names.
   *
   * :param networks: The networks list.
   * :param problems: The list to add problems to.
   */
  static checkNetworks(networks, problems) {
    const seen = new Set();
    networks.forEach((network, index) => {
      const path = `networks[${index}]`;
      if (network === null || typeof network !== "object" || Array.isArray(network)) {
        problems.push(SpecRules.problem("network.fields", path, "Each network must be an object."));
        return;
      }
      for (const field of ["name", "front_man", "hocon", "description"]) {
        if (typeof network[field] !== "string" || network[field].trim() === "") {
          problems.push(SpecRules.problem("network.fields", `${path}.${field}`, `${field} must be a non-empty string.`));
        }
      }
      if (typeof network.hocon === "string" && network.hocon.trim() !== "" && !network.hocon.endsWith(".network.json")) {
        problems.push(SpecRules.problem("network.fields", `${path}.hocon`, "hocon must point to a file ending in .network.json."));
      }
      if (typeof network.name === "string" && network.name.trim() !== "") {
        if (!/^[A-Za-z0-9_-]+$/.test(network.name)) {
          problems.push(SpecRules.problem("network.name", `${path}.name`, "name may use only letters, digits, _ and -."));
        }
        if (seen.has(network.name)) {
          problems.push(SpecRules.problem("network.unique", `${path}.name`, `Network name "${network.name}" is used more than once.`));
        }
        seen.add(network.name);
      }
    });
  }

  /**
   * Check the router address.
   *
   * :param router: The llm_router value, or undefined.
   * :param problems: The list to add problems to.
   */
  static checkRouter(router, problems) {
    if (router === undefined) {
      return;
    }
    const url = router && typeof router === "object" ? router.base_url : undefined;
    if (url === undefined) {
      return;
    }
    let ok = false;
    try {
      ok = new URL(url).protocol === "https:";
    } catch (error) {
      ok = false;
    }
    if (!ok) {
      problems.push(SpecRules.problem("router.https", "llm_router.base_url", "base_url must be an https URL."));
    }
  }

  /**
   * Check the allowed peer origins.
   *
   * :param peers: The allowed_peers value, or undefined.
   * :param problems: The list to add problems to.
   */
  static checkPeers(peers, problems) {
    if (peers === undefined) {
      return;
    }
    if (!Array.isArray(peers)) {
      problems.push(SpecRules.problem("peers.origins", "allowed_peers", "allowed_peers must be a list."));
      return;
    }
    peers.forEach((peer, index) => {
      let ok = false;
      try {
        const url = new URL(peer);
        ok = url.origin === peer && (url.protocol === "https:" || url.hostname === "localhost" || url.hostname === "127.0.0.1");
      } catch (error) {
        ok = false;
      }
      if (!ok) {
        problems.push(SpecRules.problem("peers.origins", `allowed_peers[${index}]`, "Each peer must be an origin such as https://partner.example, with no path."));
      }
    });
  }

  /**
   * Build one problem record.
   *
   * :param rule: The rule id.
   * :param path: Where in the spec it applies.
   * :param message: What is wrong.
   * :return: The problem object.
   */
  static problem(rule, path, message) {
    return { rule: rule, path: path, message: message };
  }

  /**
   * Build the result object.
   *
   * :param problems: The problems found.
   * :param networkCount: How many networks the spec lists.
   * :return: The result.
   */
  static result(problems, networkCount) {
    return { ok: problems.length === 0, networkCount: networkCount, problems: problems };
  }
}

/**
 * The page object. It keeps the spec text, the last check result and a version number
 * that goes up on every change. It also draws the page.
 */
export class SpecPage {
  /**
   * Create the page object and draw the first state.
   *
   * :param doc: The document to draw into, or null for no drawing.
   */
  constructor(doc) {
    this.doc = doc;
    this.spec = "";
    this.lastCheck = null;
    this.version = 0;
    this.render();
  }

  /**
   * Return a copy of the state as plain JSON data.
   *
   * :return: The version, the spec text, the last check and the rules.
   */
  getState() {
    return {
      version: this.version,
      spec: this.spec,
      lastCheck: this.lastCheck === null ? null : JSON.parse(JSON.stringify(this.lastCheck)),
      rules: SpecRules.RULES.map((rule) => ({ ...rule })),
      maxLength: SpecRules.MAX_LENGTH,
      exampleSpec: SpecRules.EXAMPLE,
    };
  }

  /**
   * Replace the spec text. The old check result no longer matches, so it is cleared.
   *
   * :param text: The new spec text.
   * :return: The new state, or {ok: false, reason, field} when the text is refused.
   */
  setSpec(text) {
    if (typeof text !== "string") {
      return { ok: false, reason: "The spec must be text.", field: "spec" };
    }
    if (text.length > SpecRules.MAX_LENGTH) {
      return { ok: false, reason: `The spec is longer than ${SpecRules.MAX_LENGTH} characters.`, field: "spec" };
    }
    this.spec = text;
    this.lastCheck = null;
    this.version += 1;
    this.render();
    return this.getState();
  }

  /**
   * Check the current spec text and keep the result.
   *
   * :return: The state with the new check, or {ok: false, reason} when there is no text.
   */
  runCheck() {
    if (this.spec.trim() === "") {
      return { ok: false, reason: "There is no spec text to check. Paste or set a spec first.", field: "spec" };
    }
    this.lastCheck = SpecRules.check(this.spec);
    this.version += 1;
    this.render();
    return this.getState();
  }

  /**
   * Empty the spec text and the last result.
   *
   * :return: The new state.
   */
  clear() {
    return this.setSpec("");
  }

  /**
   * Draw the spec box and the result panel from the state. The text box is not rewritten
   * while it already shows the same text, so the visitor's cursor stays where it is.
   */
  render() {
    if (!this.doc) {
      return;
    }
    const input = this.doc.getElementById("spec-input");
    if (input.value !== this.spec) {
      input.value = this.spec;
    }
    this.doc.getElementById("spec-count").textContent = `${this.spec.length} / ${SpecRules.MAX_LENGTH} characters`;
    const panel = this.doc.getElementById("check-result");
    const summary = this.doc.getElementById("check-summary");
    panel.textContent = "";
    if (this.lastCheck === null) {
      summary.textContent = "No check run yet.";
      return;
    }
    if (this.lastCheck.ok) {
      summary.textContent = `Passed all ${SpecRules.RULES.length} rules (${this.lastCheck.networkCount} network${this.lastCheck.networkCount === 1 ? "" : "s"}).`;
      return;
    }
    summary.textContent = `${this.lastCheck.problems.length} problem${this.lastCheck.problems.length === 1 ? "" : "s"} found.`;
    for (const problem of this.lastCheck.problems) {
      const item = this.doc.createElement("li");
      item.textContent = `${problem.rule}${problem.path ? ` at ${problem.path}` : ""}: ${problem.message}`;
      panel.appendChild(item);
    }
  }
}

/**
 * Wire the page's own controls to the page object.
 */
export class App {
  /**
   * The page object. It is null when there is no document, such as under Node.
   */
  static page = null;

  /**
   * Create the page object and connect the buttons. Focus moves stay here, not in the
   * page object, so an assistant action never steals focus from the chat.
   *
   * :param doc: The document, or null.
   */
  static start(doc) {
    App.page = new SpecPage(doc);
    if (!doc) {
      return;
    }
    const input = doc.getElementById("spec-input");
    input.addEventListener("input", () => {
      const result = App.page.setSpec(input.value);
      doc.getElementById("spec-error").textContent = result.ok === false ? result.reason : "";
    });
    doc.getElementById("check-button").addEventListener("click", () => {
      const result = App.page.runCheck();
      doc.getElementById("spec-error").textContent = result.ok === false ? result.reason : "";
    });
    doc.getElementById("example-button").addEventListener("click", () => {
      doc.getElementById("spec-error").textContent = "";
      App.page.setSpec(SpecRules.EXAMPLE);
      input.focus();
    });
    doc.getElementById("clear-button").addEventListener("click", () => {
      doc.getElementById("spec-error").textContent = "";
      App.page.clear();
      input.focus();
    });
  }
}

App.start(typeof document === "undefined" ? null : document);
