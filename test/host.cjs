const { registerHooks } = require("node:module");
const { pathToFileURL } = require("node:url");
const { EventEmitter } = require("node:events");
const React = require("react");

function component(name, children = {}) {
  return Object.assign((props) => React.createElement(name, null, props.children, props.actions), children);
}

const host = {
  __esModule: true,
  Action: component("Action", { SubmitForm: "SubmitForm", CopyToClipboard: "Copy", OpenInBrowser: "Open" }),
  ActionPanel: "ActionPanel",
  Form: component("Form", { TextArea: "TextArea", Dropdown: component("Dropdown", { Item: "Option" }) }),
  List: component("List", { Item: component("Item", { Detail: "Detail" }), EmptyView: "Empty", Section: "Section" }),
  Icon: {},
  LaunchType: { UserInitiated: "user" },
  Toast: { Style: {} },
  showToast: async () => {},
  clearSearchBar: async () => {},
  LocalStorage: {
    getItem: async (key) => host.storage.get(key),
    setItem: async (key, value) => host.storage.set(key, value),
  },
  useNavigation: () => navigation,
  getSelectedText: async () => "",
  launchCommand: async (options) => (host.launch = options),
  getPreferenceValues: () => ({ app_key: "id", app_secret: "secret", ...host.preferences }),
  execFile: (file, args, options, done) => done(null, "Samantha en_US # Hi\nTingting zh_CN # 你好"),
  spawn: (file, args) => {
    const child = new EventEmitter();
    child.stdin = new EventEmitter();
    child.stdin.end = (text) => (host.speech = { file, args, text });
    child.kill = () => (host.speech = undefined);
    return child;
  },
  reset() {
    host.requests = [];
    host.preferences = {};
    host.storage = new Map();
    host.launch = host.editor = host.speech = undefined;
    host.response = { errorCode: "0", translation: ["译文"], l: "en2zh-CHS" };
  },
};
const navigation = { push: (element) => (host.editor = element), pop: () => (host.editor = undefined) };
module.exports = host;
globalThis.fetch = async (url) => {
  host.requests.push(new URL(url).searchParams);
  return { ok: true, json: async () => host.response };
};

registerHooks({
  resolve(name, context, next) {
    if (["@raycast/api", "child_process"].includes(name)) {
      return { url: pathToFileURL(__filename).href, shortCircuit: true };
    }
    return next(name, context);
  },
});
