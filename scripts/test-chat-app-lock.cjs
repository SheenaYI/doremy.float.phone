/* Exercise both tool entry points with a stand-in for the Android bridge. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const storage = new Map();
const kv = {
    registerKvMigration() {},
    kvGet: key => storage.get(key),
    kvSet: (key, value) => storage.set(key, value),
    kvSetAsync: async (key, value) => storage.set(key, value),
};
const calls = [];
const messages = [];
const events = [];
const window = {
    dispatchEvent: event => events.push(event),
    AndroidShell: {
        getChatAppLockApps: () => JSON.stringify({ ok: true, apps: [{ package: "fixture.app", label: "测试应用" }] }),
        startChatAppLock: (target, minutes) => {
            calls.push([target, minutes]);
            return JSON.stringify({ ok: true, message: `已锁定「测试应用」${minutes} 分钟` });
        },
        stopChatAppLock: () => { calls.push(["stop"]); return true; },
    },
};
class CustomEvent {
    constructor(type, { detail } = {}) {
        Object.assign(this, { type, detail });
    }
}

function load(path, dependencies = {}) {
    const module = { exports: {} };
    const source = ts.transpileModule(fs.readFileSync(path, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const unused = new Proxy({}, { get: () => () => undefined });
    vm.runInNewContext(source, {
        module, exports: module.exports, window, CustomEvent, Event: CustomEvent, console,
        require: id => dependencies[id] ?? unused,
    }, { filename: path });
    return module.exports;
}

(async () => {
    const bridge = load("lib/device-action/bridge.ts", {
        "../device-compatibility": { isCompatibilityFeatureEnabled: () => true },
    });
    const permissions = load("lib/focus-permissions.ts", { "./kv-db": kv, "./device-action/bridge": bridge });
    const caps = load("lib/internal-capability-storage.ts", { "./kv-db": kv });
    const lock = load("lib/chat-app-lock.ts", {
        "./kv-db": kv, "./device-action/bridge": bridge, "./focus-permissions": permissions,
    });
    const toolStorage = load("lib/tool-storage.ts", {
        "./kv-db": kv, "./internal-capability-storage": caps,
        "./custom-app-sdk-registry": { loadCustomAppToolsForContext: () => [] },
        "./builtin-phone-workflows": {
            BUILTIN_PHONE_WORKFLOW_PACKAGE_ID: "fixture-default", BUILTIN_PHONE_WORKFLOWS: [],
            BUILTIN_PHONE_WORKFLOW_PACKAGE: { id: "fixture-default" },
        },
    });
    const executor = load("lib/tool-executor.ts", {
        "./tool-storage": toolStorage, "./internal-capability-storage": caps, "./chat-app-lock": lock,
        "./abort-utils": { throwIfAborted() {} },
        "./character-storage": { loadCharacters: () => [{ id: "fixture", name: "角色" }] },
    });
    const context = { appId: "chat", sourceEngine: "chat", characterId: "fixture" };
    const execute = async args => (await executor.executeToolCalls([{ name: "锁应用", args }], context))[0];
    const listed = () => toolStorage.getEnabledTools("chat").find(tool => tool.name === "锁应用");
    assert.equal(listed(), undefined);
    assert.equal((await execute({})).success, false);
    caps.saveInternalCapabilities(caps.loadInternalCapabilities().map(cap => cap.id === caps.CHAT_APP_LOCK_CAPABILITY_ID
        ? { ...cap, enabled: true } : cap));
    assert.equal(listed().source, "internal");
    assert.equal((await execute({})).success, false);
    await permissions.setFocusDeviceLockEnabled(true);
    assert.equal((await execute({})).success, false);
    lock.saveChatAppLockTarget("fixture.app");
    calls.length = 0;
    assert.equal((await execute({ minutes: 0 })).success, false);
    assert.equal((await execute({ minutes: 121 })).success, false);
    assert.equal(calls.length, 0);
    const success = await execute({});
    assert.match(success.userNotice, /已锁定.*25 分钟/);
    assert.deepEqual(calls.at(-1), ["fixture.app", 25]);

    const engine = load("lib/reality-bridge/engine.ts", {
        "../character-storage": { loadCharacters: () => [{ id: "fixture" }] },
        "../internal-capability-storage": caps,
        "../tool-executor": executor,
        "../chat-storage": {
            loadChatContacts: () => [{ characterId: "fixture" }],
            createOrGetSession: () => ({ id: "fixture-chat" }),
            pushChatMessage: message => messages.push(message),
        },
    });
    const rule = { schedule: { enabled: true }, actions: { tool: { name: "锁应用", args: { minutes: 10 }, characterId: "fixture" } } };
    const runRule = () => engine.testRunRule(rule, { type: "测试", payload: "" });
    const result = await runRule();
    assert.match(result.actions.join(" "), /已锁定.*10 分钟/);
    assert.deepEqual(calls.at(-1), ["fixture.app", 10]);
    assert.equal(messages.at(-1).sessionId, "fixture-chat");
    assert.equal(messages.at(-1).mediaType, "tool_notice");
    assert.match(messages.at(-1).content, /已锁定.*10 分钟/);
    assert.equal(events.at(-1).detail.sessionId, "fixture-chat");

    window.AndroidShell.startChatAppLock = () => JSON.stringify({ ok: false, reason: "无障碍未开启" });
    assert.match((await runRule()).actions.join(" "), /失败.*无障碍未开启/);
    assert.match(messages.at(-1).content, /失败.*无障碍未开启/);
    await permissions.setFocusDeviceLockEnabled(false);
    assert.deepEqual(calls.at(-1), ["stop"]);
    console.log("PASS: toolbox listing, permission and duration gates, lock bridge, reality rule and chat tool notices");
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
