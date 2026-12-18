// Registers this website's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// The actions only wrap the page object's methods in script.js: the rules live there.
import { App } from "./script.js";

/**
 * Describes the page's operations as actions the agents can call.
 *
 * Each action wraps a method the page's own buttons also use, so the assistant and the
 * visitor share one set of rules. None is irreversible: the visitor can undo each on
 * the page by editing the text or pressing Clear.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.setSpecAction());
    actions.register(SiteActions.runCheckAction());
    actions.register(SiteActions.clearSpecAction());
  }

  /**
   * Describe the read action that returns the page's state.
   *
   * :return: The action definition.
   */
  static readStateAction() {
    return {
      name: "get_site_state",
      description: "Read the manifest text now in the page's box, the result of the last check (null if none since the text last changed), the list of rules the checker applies, the size limit and an example manifest that passes every rule. Changes nothing. Call it before answering about what is in the box or which rules exist, and again in each turn that needs it: the visitor can also edit the box.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readState,
    };
  }

  /**
   * Return a fresh copy of the page state.
   *
   * :return: The page state as plain JSON data.
   */
  static readState() {
    return App.page.getState();
  }

  /**
   * Describe the write that puts text in the manifest box.
   *
   * :return: The action definition.
   */
  static setSpecAction() {
    return {
      name: "set_spec",
      description: "Replace the text in the page's manifest box. Call it only when the visitor asks you to load or change a manifest, for example the example from website_get_site_state. It replaces what is there and clears the last check, so do not call it when the visitor only asks a question. Returns the new state, or ok false with a reason if the text is too long.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["spec"],
        properties: {
          spec: {
            type: "string",
            maxLength: 20000,
            description: "The full manifest text to put in the box, from the visitor or from the example in website_get_site_state.",
          },
        },
      },
      execute: SiteActions.setSpec,
    };
  }

  /**
   * Put the text in the box through the page's own method.
   *
   * :param args: The validated arguments with spec.
   * :return: The updated page state, which becomes the tool receipt.
   */
  static setSpec(args) {
    return App.page.setSpec(args.spec);
  }

  /**
   * Describe the write that runs the check.
   *
   * :return: The action definition.
   */
  static runCheckAction() {
    return {
      name: "run_check",
      description: "Run the checker on the text now in the box and show the result on the page. Call it when the visitor asks to check the manifest. It changes only the result panel. Returns the new state, whose lastCheck lists each problem with its rule, path and message, or ok false with a reason if the box is empty.",
      effect: "write",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.runCheck,
    };
  }

  /**
   * Run the check through the page's own method.
   *
   * :return: The updated page state, or a refusal.
   */
  static runCheck() {
    return App.page.runCheck();
  }

  /**
   * Describe the write that empties the box.
   *
   * :return: The action definition.
   */
  static clearSpecAction() {
    return {
      name: "clear_spec",
      description: "Empty the manifest box and the last result. Call it only when the visitor asks to clear or start over. Returns the new state.",
      effect: "write",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.clearSpec,
    };
  }

  /**
   * Clear the box through the page's own method.
   *
   * :return: The updated page state.
   */
  static clearSpec() {
    return App.page.clear();
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
